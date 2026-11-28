import { useEffect, useRef, useState } from "react";
import { isLive } from "../api/client";
import { fieldSource, fieldValue, useConfigSection } from "../api/useConfigSection";
import { EnvSourceBadge, Field, Fieldset, SaveBar, SectionCard, inputCls } from "./ui";

const FALLBACK: Record<string, unknown> = { api_key: "", broadcaster_id: "" };

/**
 * Human-readable source for one credential. A saved value reads as the
 * database, "default" reads as not configured, and anything else is the
 * winning environment variable.
 */
export function sourceCopy(source: string): string {
  if (source === "db") return "saved in the database";
  if (source === "default") return "not configured";
  return `set by environment: ${source}`;
}

function SourceLine({ label, source }: { label: string; source: string }) {
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted" role="status">
      <span>
        {label}: {sourceCopy(source)}
      </span>
      <EnvSourceBadge source={source} />
    </p>
  );
}

export function SermonAudioCredentialsSection({ show }: { show: (m: string) => void }) {
  const { fields, save } = useConfigSection("sermonaudio", FALLBACK);
  const savedBroadcaster = String(fieldValue(fields, "broadcaster_id", ""));
  const [broadcasterId, setBroadcasterId] = useState(savedBroadcaster);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const editedDuringSave = useRef(false);

  useEffect(() => {
    if (savingRef.current) return;
    if (editedDuringSave.current) {
      editedDuringSave.current = false;
      return;
    }
    setBroadcasterId(savedBroadcaster);
  }, [savedBroadcaster]);

  const apiField = fields["api_key"];
  const apiSource = fieldSource(fields, "api_key");
  const broadcasterSource = fieldSource(fields, "broadcaster_id");
  const dirty = broadcasterId !== savedBroadcaster || apiKey !== "";

  const onSave = () => {
    if (saving) return;
    setSaving(true);
    savingRef.current = true;
    editedDuringSave.current = false;
    const values: Record<string, unknown> = { broadcaster_id: broadcasterId };
    if (apiKey.trim()) values["api_key"] = apiKey;
    void save(values)
      .then(() => {
        if (!editedDuringSave.current) setApiKey("");
        show(isLive ? "SermonAudio credentials saved." : "SermonAudio credentials saved (demo).");
      })
      .catch((e) => show(`Could not save: ${(e as Error).message}`))
      .finally(() => {
        savingRef.current = false;
        setSaving(false);
      });
  };

  return (
    <SectionCard
      title="Single-account fallback"
      sub="The credentials used when no per-broadcaster account is selected. The environment can supply them; the database keeps them once seeded, and an exported variable wins while it is set."
    >
      <Fieldset
        legend="Fallback credentials"
        help="Used only when a teaching does not pick a per-broadcaster account."
      >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label="Broadcaster ID"
          htmlFor="sa-cred-bid"
          hint="The broadcaster ID from the database or the SERMONAUDIO_BROADCASTER_ID environment variable."
        >
          <input
            id="sa-cred-bid"
            value={broadcasterId}
            onChange={(e) => {
              if (savingRef.current) editedDuringSave.current = true;
              setBroadcasterId(e.target.value);
            }}
            className={`${inputCls} font-mono`}
            autoComplete="off"
          />
          <SourceLine label="Broadcaster ID source" source={broadcasterSource} />
        </Field>
        <Field
          label="API key"
          htmlFor="sa-cred-key"
          hint="Write-only. Only the last 4 characters ever display. Leave blank to keep the stored key."
        >
          <input
            id="sa-cred-key"
            type="password"
            value={apiKey}
            onChange={(e) => {
              if (savingRef.current) editedDuringSave.current = true;
              setApiKey(e.target.value);
            }}
            className={`${inputCls} font-mono`}
            autoComplete="new-password"
            placeholder="Leave blank to keep the current key"
          />
          {apiField?.has_value ? (
            <p className="mt-1 text-xs text-muted">
              A key is saved{apiField.masked ? ` (${apiField.masked})` : ""}. Leave blank to keep it.
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted">No key saved yet.</p>
          )}
          <SourceLine label="API key source" source={apiSource} />
        </Field>
      </div>
      </Fieldset>

      <SaveBar dirty={dirty} busy={saving} onSave={onSave} label="Save fallback credentials" />
    </SectionCard>
  );
}
