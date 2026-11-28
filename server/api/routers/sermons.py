from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from server.api import mapping
from server.api.db import get_repository
from server.api.routers.auth import require_user
from server.api.schemas import (
    EditPlanOut,
    SermonDetailOut,
    SermonListItem,
    SermonListOut,
    SermonPlanOut,
    TranscriptOut,
)
from server.api.scoping import is_admin, may_claim, request_user, scope_rows, visible

router = APIRouter(prefix="/api/sermons", tags=["sermons"])

library_router = APIRouter(prefix="/api/library", tags=["library"])

logger = logging.getLogger(__name__)

_TRANSCRIPT_LIMIT = 50_000

_SORT_KEYS = {"date", "title", "duration"}

_FACET_LIMIT = 200

LifecycleState = Literal["draft", "needs_review", "processing", "ready", "published", "failed"]

_LIFECYCLE_STATES: tuple[LifecycleState, ...] = (
    "draft",
    "needs_review",
    "processing",
    "ready",
    "published",
    "failed",
)


def _lifecycle_state(row: dict) -> LifecycleState:
    status = str(row.get("status") or "").strip().lower()
    edit_status = str(row.get("edit_status") or "").strip().lower()
    upload_status = str(row.get("upload_status") or "").strip().lower()
    plan_status = str(row.get("latest_plan_status") or "").strip().lower()
    if status == "error" or upload_status == "failed" or edit_status == "failed":
        return "failed"
    if edit_status == "applied":
        return "processing"
    if edit_status == "rendered":
        return "ready"
    if plan_status == "pending_review" or edit_status == "pending_review":
        return "needs_review"
    if edit_status == "uploaded" or status == "processed":
        return "published"
    return "draft"


def _lifecycle_counts(rows: list[dict]) -> dict[str, int]:
    counts = dict.fromkeys(_LIFECYCLE_STATES, 0)
    for row in rows:
        counts[_lifecycle_state(row)] += 1
    return counts


def _facet_counts(values: list[str]) -> list[dict[str, Any]]:
    counts: dict[str, int] = {}
    for value in values:
        if not value:
            continue
        counts[value] = counts.get(value, 0) + 1
    ordered = sorted(counts.items(), key=lambda item: (-item[1], item[0].lower()))
    return [{"name": name, "count": count} for name, count in ordered[:_FACET_LIMIT]]


@library_router.get("/facets")
def library_facets(user=Depends(require_user)) -> dict[str, list[dict[str, Any]]]:
    repo = get_repository()
    rows = scope_rows(repo.get_all_sermons(), user, "sermons")
    return {
        "speakers": _facet_counts([str(row.get("speaker") or "").strip() for row in rows]),
        "series": _facet_counts([str(row.get("series_title") or "").strip() for row in rows]),
        "event_types": _facet_counts([str(row.get("event_type") or "").strip() for row in rows]),
    }


class SermonCreateBody(BaseModel):
    title: str
    speaker: str = ""
    recorded_date: str = ""
    series_title: str = ""
    description: str = ""


@router.post("", status_code=201)
def create_draft_sermon(request: Request, body: SermonCreateBody) -> dict:
    user = request_user(request)
    if user is None:
        raise HTTPException(status_code=401, detail="authentication required")
    from src.sermon_identity import derive_sermon_id

    resolved_title = body.title.strip() or "Untitled"
    sermon_id = derive_sermon_id(body.speaker, body.recorded_date, resolved_title)
    from server.api.accounts import get_db_path
    from ui.database import SermonDatabase, SermonRepository

    repo = SermonRepository(SermonDatabase(db_path=get_db_path()))
    if not may_claim(repo.get_sermon(sermon_id), user):
        raise HTTPException(
            status_code=403,
            detail="a sermon with this identity is owned by another user",
        )
    ok = repo.save_sermon(
        {
            "id": sermon_id,
            "title": resolved_title,
            "speaker": body.speaker.strip(),
            "recorded_date": body.recorded_date.strip(),
            "series_title": body.series_title.strip(),
            "description": body.description.strip(),
            "status": "draft",
            "user_id": user.get("id"),
        },
        required_owner=user.get("id"),
        allow_owner_override=is_admin(user),
    )
    if not ok:
        if not may_claim(repo.get_sermon(sermon_id), user):
            raise HTTPException(
                status_code=403,
                detail="a sermon with this identity is owned by another user",
            )
        raise HTTPException(status_code=500, detail="could not save sermon")
    return {
        "id": sermon_id,
        "title": body.title.strip(),
        "speaker": body.speaker.strip(),
        "recorded_date": body.recorded_date.strip(),
        "series_title": body.series_title.strip(),
        "status": "draft",
    }


def _row_to_list_item(row: dict) -> SermonListItem:
    return SermonListItem(
        id=str(row.get("id") or ""),
        title=str(row.get("title") or ""),
        speaker=str(row.get("speaker") or ""),
        date=str(row.get("recorded_date") or ""),
        duration=mapping.format_duration(row.get("duration")),
        series=str(row.get("series_title") or ""),
        status=str(row.get("status") or ""),
        edit_status=(
            str(row["edit_status"]) if row.get("edit_status") else None
        ),
        upload_status=(
            str(row["upload_status"]) if row.get("upload_status") else None
        ),
        plan_status=(
            str(row["latest_plan_status"]) if row.get("latest_plan_status") else None
        ),
    )


def _row_remove_segments(row: dict, start: float, end: float) -> list[dict[str, float]]:
    raw = row.get("remove_segments")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            raw = []
    if not isinstance(raw, list):
        return []
    from src.auto_edit import normalize_remove_segments

    normalized, problems = normalize_remove_segments(raw, start, end)
    return [] if problems else normalized


def _row_to_plan(sermon_id: str, row: dict, revisions_total: int) -> EditPlanOut:
    start = row.get("proposed_start")
    if start is None:
        start = row.get("final_start")
    end = row.get("proposed_end")
    if end is None:
        end = row.get("final_end")
    return EditPlanOut(
        sermon_id=sermon_id,
        status=str(row.get("status") or ""),
        revision=int(row.get("revision") or 0),
        revisions_total=revisions_total,
        confidence=mapping.confidence_percent(row.get("confidence")),
        qa_judgment=str(row.get("qa_judgment") or ""),
        evidence=str(row.get("evidence") or ""),
        start_sec=float(start) if start is not None else None,
        end_sec=float(end) if end is not None else None,
        remove_segments=_row_remove_segments(
            row, float(start or 0.0), float(end or 0.0)
        ),
        offset_sec=float(row.get("audio_offset") or 0.0),
        detection_status=str(row.get("detection_status") or "ok"),
        reasoning=str(row.get("reasoning") or ""),
        notes=str(row.get("notes") or ""),
    )


@router.get("", response_model=SermonListOut)
def list_sermons(
    request: Request,
    search: str = Query(default=""),
    sort: str = Query(default="date"),
    limit: int | None = Query(default=None, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    state: LifecycleState | None = Query(
        default=None,
        description=(
            "Filter by derived lifecycle state. The state is derived from "
            "status, edit_status, upload_status and the latest plan status, "
            "matching the console. Applied before sorting and paging. An "
            "unknown value is rejected with 422."
        ),
    ),
) -> SermonListOut:
    """List sermons, optionally filtered by derived lifecycle state.

    ``counts`` always covers the search-scoped rows before the ``state``
    filter, so the console can show how many sermons sit in each state while
    ``total``/paging reflect the filtered set. The six counts sum to the
    search-scoped total, which equals ``total`` when no ``state`` is given.
    """
    repo = get_repository()
    rows = scope_rows(repo.get_all_sermons(), request_user(request), "sermons")
    needle = search.strip().lower()
    if needle:
        tokens = needle.split()
        rows = [
            row
            for row in rows
            if all(
                token
                in " ".join(
                    str(row.get(key) or "")
                    for key in ("title", "speaker", "series_title")
                ).lower()
                for token in tokens
            )
        ]
    counts = _lifecycle_counts(rows)
    if state is not None:
        rows = [row for row in rows if _lifecycle_state(row) == state]
    key = sort if sort in _SORT_KEYS else "date"
    if key == "title":
        rows.sort(key=lambda row: str(row.get("title") or "").lower())
    elif key == "duration":
        rows.sort(key=lambda row: -(float(row.get("duration") or 0.0)))
    else:
        rows.sort(key=lambda row: str(row.get("recorded_date") or ""), reverse=True)
    total = len(rows)
    if limit is not None:
        rows = rows[offset : offset + limit]
    elif offset:
        rows = rows[offset:]
    items = [_row_to_list_item(row) for row in rows]
    return SermonListOut(items=items, total=total, counts=counts)


@router.get("/{sermon_id}", response_model=SermonDetailOut)
def get_sermon(request: Request, sermon_id: str) -> SermonDetailOut:
    repo = get_repository()
    sermon = repo.get_sermon(sermon_id)
    if sermon is None or not visible(sermon.get("user_id"), request_user(request)):
        raise HTTPException(status_code=404, detail="sermon not found")
    files = repo.get_sermon_files(sermon_id)
    current_plan = repo.get_current_edit_plan(sermon_id)
    content = sermon.get("content") or {}
    upload_info = sermon.get("upload_info") or {}
    transcript = content.get("transcript_text") or ""
    description = content.get("description") or sermon.get("description")
    try:
        duration_seconds = (
            float(sermon["duration"]) if sermon.get("duration") is not None else None
        )
    except (TypeError, ValueError):
        duration_seconds = None
    return SermonDetailOut(
        id=str(sermon.get("id") or sermon_id),
        title=str(sermon.get("title") or ""),
        speaker=str(sermon.get("speaker") or ""),
        date=str(sermon.get("recorded_date") or ""),
        duration=mapping.format_duration(duration_seconds),
        duration_seconds=duration_seconds,
        series=str(sermon.get("series_title") or ""),
        status=str(sermon.get("status") or ""),
        edit_status=(
            str(sermon["edit_status"]) if sermon.get("edit_status") else None
        ),
        plan_status=(
            str(current_plan["status"])
            if current_plan and current_plan.get("status")
            else None
        ),
        description=str(description) if description else None,
        description_needs_review=bool(sermon.get("description_needs_review")),
        files=[
            {
                "file_type": str(item.get("file_type") or ""),
                "file_path": str(item.get("file_path") or ""),
                "file_size": item.get("file_size"),
            }
            for item in files
        ],
        transcript_available=bool(transcript.strip()),
        transcript_length=len(transcript),
        sermonaudio_id=(
            str(upload_info["sermonaudio_id"])
            if upload_info.get("sermonaudio_id")
            else None
        ),
        upload_date=(
            str(upload_info["upload_date"]) if upload_info.get("upload_date") else None
        ),
        upload_status=(
            str(upload_info["upload_status"])
            if upload_info.get("upload_status")
            else None
        ),
        bible_text=str(sermon["bible_text"]) if sermon.get("bible_text") else None,
        scripture_reference=(
            str(sermon["scripture_reference"])
            if sermon.get("scripture_reference")
            else None
        ),
        hashtags=str(content["hashtags"]) if content.get("hashtags") else None,
    )


@router.get("/{sermon_id}/plan", response_model=SermonPlanOut)
def get_sermon_plan(request: Request, sermon_id: str) -> SermonPlanOut:
    repo = get_repository()
    sermon = repo.get_sermon(sermon_id)
    if sermon is None or not visible(sermon.get("user_id"), request_user(request)):
        raise HTTPException(status_code=404, detail="sermon not found")
    history_rows = repo.get_edit_plan_history(sermon_id)
    history = [
        _row_to_plan(sermon_id, row, len(history_rows)) for row in history_rows
    ]
    current = repo.get_current_edit_plan(sermon_id)
    plan = _row_to_plan(sermon_id, current, len(history_rows)) if current else None
    return SermonPlanOut(plan=plan, history=history)


@router.get("/{sermon_id}/transcript", response_model=TranscriptOut)
def get_sermon_transcript(request: Request, sermon_id: str) -> TranscriptOut:
    repo = get_repository()
    sermon = repo.get_sermon(sermon_id)
    if sermon is None or not visible(sermon.get("user_id"), request_user(request)):
        raise HTTPException(status_code=404, detail="sermon not found")
    content = sermon.get("content") or {}
    full = content.get("transcript_text") or ""
    if len(full) > _TRANSCRIPT_LIMIT:
        marker = f"\n…[truncated at {_TRANSCRIPT_LIMIT} of {len(full)} characters]"
        return TranscriptOut(
            id=str(sermon.get("id") or sermon_id),
            transcript=full[:_TRANSCRIPT_LIMIT] + marker,
            truncated=True,
            total_length=len(full),
        )
    return TranscriptOut(
        id=str(sermon.get("id") or sermon_id),
        transcript=full,
        truncated=False,
        total_length=len(full),
    )


class SermonUpdateBody(BaseModel):
    title: str | None = None
    subtitle: str | None = None
    speaker: str | None = None
    series_title: str | None = None
    recorded_date: str | None = None
    event_type: str | None = None
    bible_text: str | None = None
    scripture_reference: str | None = None
    description: str | None = None
    hashtags: str | None = None
    church_name: str | None = None
    notes: str | None = None


@router.patch("/{sermon_id}", response_model=SermonDetailOut)
def update_sermon(
    request: Request, sermon_id: str, body: SermonUpdateBody
) -> SermonDetailOut:
    user = request_user(request)
    from server.api.accounts import get_db_path
    from ui.database import SermonDatabase, SermonRepository

    repo = SermonRepository(SermonDatabase(db_path=get_db_path()))
    sermon = repo.get_sermon(sermon_id)
    if sermon is None or not visible(sermon.get("user_id"), user):
        raise HTTPException(status_code=404, detail="sermon not found")
    updates: dict[str, Any] = {}
    fields = (
        "title",
        "subtitle",
        "speaker",
        "series_title",
        "recorded_date",
        "event_type",
        "bible_text",
        "scripture_reference",
        "description",
        "hashtags",
        "church_name",
        "notes",
    )
    for field in fields:
        value = getattr(body, field)
        if value is None:
            continue
        text = value.strip()
        updates[field] = (text or "Untitled") if field == "title" else text
    if not updates:
        raise HTTPException(status_code=422, detail="no fields to update")
    if not repo.update_sermon_metadata(sermon_id, updates):
        raise HTTPException(status_code=500, detail="could not update sermon")
    return get_sermon(request, sermon_id)


def _resolve_output_root() -> Path:
    base = Path(__file__).resolve().parent.parent.parent
    root = base / "processed_sermons"
    configured = ""
    try:
        from ui.config_utils import resolve_config

        configured = str((resolve_config() or {}).get("output_directory") or "").strip()
    except Exception as exc:
        logger.warning("Could not resolve output_directory: %s", exc)
    if not configured:
        try:
            import yaml

            cfg_path = base / "config.yaml"
            if cfg_path.exists():
                cfg = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) or {}
                configured = str(cfg.get("output_directory") or "").strip()
        except Exception as exc:
            logger.warning("Could not read legacy output_directory: %s", exc)
    if configured:
        candidate = Path(configured)
        root = candidate if candidate.is_absolute() else base / candidate
    return root


def _remove_sermon_media(sermon_id: str, file_paths: list[str]) -> list[dict]:
    """Move a sermon's media to trash; never unlink and never touch a cloud object.

    Directories are only moved when they sit under the configured output root,
    so a file path pointing at unrelated user media is left alone. A cloud
    reference is reported as recoverable where it already lives.
    """
    from src.safe_delete import is_remote_reference, keep_remote_media, trash_local

    records: list[dict] = []
    root = _resolve_output_root().resolve()
    seen: set[str] = set()
    for raw in file_paths or []:
        value = str(raw or "").strip()
        if not value:
            continue
        if is_remote_reference(value):
            records.append(
                keep_remote_media(
                    value,
                    reason="sermon_deleted",
                    sermon_id=sermon_id,
                    stage="library_delete",
                ).to_dict()
            )
            continue
        try:
            parent = Path(value).expanduser().resolve().parent
        except (OSError, RuntimeError):
            continue
        if str(parent) in seen or parent == root or root not in parent.parents:
            continue
        seen.add(str(parent))
        record = trash_local(
            parent,
            reason="sermon_deleted",
            sermon_id=sermon_id,
            stage="library_delete",
        )
        if record is not None:
            records.append(record.to_dict())
    return records


@router.delete("/{sermon_id}")
def delete_sermon(sermon_id: str, user=Depends(require_user)) -> dict:
    from server.api.accounts import get_db_path
    from ui.database import SermonDatabase, SermonRepository

    repo = SermonRepository(SermonDatabase(db_path=get_db_path()))
    sermon = repo.get_sermon(sermon_id)
    if sermon is None or not visible(sermon.get("user_id"), user):
        raise HTTPException(status_code=404, detail="sermon not found")
    files = repo.get_sermon_files(sermon_id)
    if not repo.delete_sermon(sermon_id):
        raise HTTPException(status_code=500, detail="could not delete sermon")
    trash = _remove_sermon_media(
        sermon_id, [str(item.get("file_path") or "") for item in files if item.get("file_path")]
    )
    return {"deleted": True, "id": sermon_id, "recoverable": True, "trash": trash}
