from __future__ import annotations

import json
import sqlite3
import threading
import time
from datetime import datetime
from typing import Any

import pytest

from server.api.accounts import get_db_path
from ui.job_queue import INTERRUPTED_BY_RESTART_MARKER

_JOB_COLUMNS = (
    "id, type, title, description, status, progress, parameters, result, logs,"
    " created_at, started_at, completed_at, can_cancel, can_retry, priority, user_id,"
    " retry_of"
)


def _insert_job(
    job_id: str,
    user_id: str | None,
    status: str = "failed",
    *,
    created_at: str | None = None,
    result: dict[str, Any] | None = None,
    logs: list[str] | None = None,
    retry_of: str | None = None,
) -> None:
    created_at = created_at or datetime.now().isoformat()
    started_at = created_at if status != "queued" else None
    completed_at = created_at if status in {"completed", "failed", "cancelled"} else None
    if result is None:
        result = {"success": False, "message": "failed", "error": "boom"}
    if logs is None:
        logs = [f"original log {job_id}"]
    conn = sqlite3.connect(get_db_path())
    from ui.job_queue import _ensure_job_columns

    _ensure_job_columns(conn)
    conn.execute(
        f"INSERT INTO background_jobs ({_JOB_COLUMNS})"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            job_id,
            "validation",
            f"Job {job_id}",
            f"Description {job_id}",
            status,
            65.0,
            json.dumps({"sermon_id": "s-a", "nested": {"keep": True}}),
            json.dumps(result),
            json.dumps(logs),
            created_at,
            started_at,
            completed_at,
            True,
            True,
            7,
            user_id,
            retry_of,
        ),
    )
    conn.commit()
    conn.close()


def _job_row(job_id: str) -> dict[str, Any]:
    conn = sqlite3.connect(get_db_path())
    conn.row_factory = sqlite3.Row
    row = conn.execute(
        f"SELECT {_JOB_COLUMNS} FROM background_jobs WHERE id = ?", (job_id,)
    ).fetchone()
    conn.close()
    assert row is not None
    return dict(row)


def _job_count() -> int:
    conn = sqlite3.connect(get_db_path())
    count = conn.execute("SELECT COUNT(*) FROM background_jobs").fetchone()[0]
    conn.close()
    return count


@pytest.mark.parametrize("status", ["failed", "cancelled"])
def test_retry_clones_terminal_job_and_preserves_original(client, scoped_setup, status):
    original_id = "job-retry"
    _insert_job(original_id, scoped_setup["a"]["id"], status)
    before = _job_row(original_id)

    response = client.post(f"/api/jobs/{original_id}/retry", headers=scoped_setup["a"]["headers"])

    assert response.status_code == 202, response.text
    body = response.json()
    assert body["status"] == "queued"
    clone_id = body["job_id"]
    assert clone_id != original_id
    assert _job_row(original_id) == before

    clone = _job_row(clone_id)
    for field in ("type", "title", "description", "parameters", "priority", "user_id"):
        assert clone[field] == before[field]
    assert clone["retry_of"] == original_id
    assert clone["status"] == "queued"
    assert clone["progress"] == 0.0
    assert clone["started_at"] is None
    assert clone["completed_at"] is None
    assert clone["result"] is None
    logs = json.loads(clone["logs"])
    assert any(original_id in line for line in logs)
    assert logs != json.loads(before["logs"])


def _retry_clone_ids(original_id: str) -> list[str]:
    conn = sqlite3.connect(get_db_path())
    rows = conn.execute(
        "SELECT id FROM background_jobs WHERE retry_of = ? ORDER BY created_at",
        (original_id,),
    ).fetchall()
    conn.close()
    return [row[0] for row in rows]


def test_retry_twice_returns_the_same_queued_clone(client, scoped_setup):
    original_id = "job-retry-twice"
    _insert_job(original_id, scoped_setup["a"]["id"], "failed")
    original = _job_row(original_id)
    headers = scoped_setup["a"]["headers"]

    first = client.post(f"/api/jobs/{original_id}/retry", headers=headers)
    second = client.post(f"/api/jobs/{original_id}/retry", headers=headers)

    assert first.status_code == 202, first.text
    assert second.status_code == 202, second.text
    assert first.json()["job_id"] == second.json()["job_id"]
    assert _retry_clone_ids(original_id) == [first.json()["job_id"]]
    assert _job_row(original_id) == original

    clone = _job_row(first.json()["job_id"])
    assert clone["retry_of"] == original_id
    assert clone["status"] == "queued"


def test_concurrent_retries_create_one_clone(client, scoped_setup):
    original_id = "job-retry-race"
    _insert_job(original_id, scoped_setup["a"]["id"], "failed")
    headers = scoped_setup["a"]["headers"]
    barrier = threading.Barrier(2)
    results: list[object] = [None, None]

    def call(index: int) -> None:
        barrier.wait()
        results[index] = client.post(f"/api/jobs/{original_id}/retry", headers=headers)

    threads = [threading.Thread(target=call, args=(i,)) for i in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert [result.status_code for result in results] == [202, 202]
    clone_ids = {result.json()["job_id"] for result in results}
    assert len(clone_ids) == 1
    assert _retry_clone_ids(original_id) == list(clone_ids)
    assert _job_row(original_id)["status"] == "failed"


def test_retry_after_the_clone_finishes_creates_a_new_clone(client, scoped_setup):
    original_id = "job-retry-after-done"
    _insert_job(original_id, scoped_setup["a"]["id"], "failed")
    headers = scoped_setup["a"]["headers"]

    first = client.post(f"/api/jobs/{original_id}/retry", headers=headers)
    assert first.status_code == 202, first.text
    conn = sqlite3.connect(get_db_path())
    conn.execute(
        "UPDATE background_jobs SET status = 'failed', completed_at = ? WHERE id = ?",
        (datetime.now().isoformat(), first.json()["job_id"]),
    )
    conn.commit()
    conn.close()

    second = client.post(f"/api/jobs/{original_id}/retry", headers=headers)

    assert second.status_code == 202, second.text
    assert second.json()["job_id"] != first.json()["job_id"]
    assert len(_retry_clone_ids(original_id)) == 2


def test_retry_from_two_queue_instances_creates_one_clone(client, scoped_setup):
    from ui.job_queue import JobQueue

    original_id = "job-retry-two-queues"
    _insert_job(original_id, scoped_setup["a"]["id"], "failed")
    queues = [JobQueue(run_workers=False, worker_id=f"retry-queue-{i}") for i in range(2)]
    barrier = threading.Barrier(2)
    results: list[str | None] = [None, None]

    def call(index: int) -> None:
        barrier.wait()
        results[index] = queues[index].retry_job_clone(original_id)

    threads = [threading.Thread(target=call, args=(i,)) for i in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert results[0] is not None
    assert results[0] == results[1]
    assert _retry_clone_ids(original_id) == [results[0]]
    assert _job_row(original_id)["status"] == "failed"


def test_active_retry_clone_without_a_database_uses_memory(client, scoped_setup):
    from ui.job_queue import JobQueue, JobStatus, JobType

    queue = JobQueue(run_workers=False)
    queue.db = None
    clone_id = queue.add_job(
        JobType.VALIDATION,
        "Retry",
        "Retry of job original",
        retry_of="original",
    )

    assert queue._active_retry_clone("original") == clone_id

    queue.get_job(clone_id).status = JobStatus.RUNNING
    assert queue._active_retry_clone("original") == clone_id

    queue.get_job(clone_id).status = JobStatus.PAUSED
    assert queue._active_retry_clone("original") is None

    queue.get_job(clone_id).status = JobStatus.FAILED
    assert queue._active_retry_clone("original") is None


def test_retry_ownership_matches_job_visibility(client, scoped_setup):
    original_id = "job-owned"

    _insert_job(original_id, scoped_setup["a"]["id"])

    foreign = client.post(f"/api/jobs/{original_id}/retry", headers=scoped_setup["b"]["headers"])
    assert foreign.status_code == 404
    assert _job_count() == 4

    admin = client.post(f"/api/jobs/{original_id}/retry", headers=scoped_setup["admin_headers"])
    assert admin.status_code == 202, admin.text
    assert _job_row(admin.json()["job_id"])["user_id"] == scoped_setup["a"]["id"]
    assert _job_row(original_id)["status"] == "failed"


def test_retry_missing_job_returns_404(client, scoped_setup):
    assert client.post("/api/jobs/missing/retry").status_code == 401
    response = client.post("/api/jobs/missing/retry", headers=scoped_setup["a"]["headers"])
    assert response.status_code == 404
    assert _job_count() == 3


@pytest.mark.parametrize("status", ["queued", "running", "completed"])
def test_retry_rejects_jobs_that_are_not_failed_or_cancelled(client, scoped_setup, status):
    job_id = f"job-{status}"
    _insert_job(job_id, scoped_setup["a"]["id"], status)

    response = client.post(f"/api/jobs/{job_id}/retry", headers=scoped_setup["a"]["headers"])

    assert response.status_code == 409
    assert _job_row(job_id)["status"] == status
    assert _job_count() == 4


def test_retried_job_is_executable(client, scoped_setup, monkeypatch):
    import ui.job_queue as job_queue
    from ui.job_queue import JobQueue, JobResult

    original_id = "job-executable"
    _insert_job(original_id, scoped_setup["a"]["id"], "queued")
    submit = JobQueue(run_workers=False, worker_id="retry-submit")
    submit.start()
    conn = sqlite3.connect(get_db_path())
    conn.execute(
        "UPDATE background_jobs SET status = 'failed', completed_at = ? WHERE id = ?",
        (datetime.now().isoformat(), original_id),
    )
    conn.commit()
    conn.close()
    monkeypatch.setattr(job_queue, "_submit_queue", submit)

    executed = threading.Event()
    executed_ids: list[str] = []

    def executor(job) -> JobResult:
        executed_ids.append(job.id)
        executed.set()
        return JobResult(success=True, message="done")

    monkeypatch.setattr(JobQueue, "_resources_available", lambda self: True)
    worker = JobQueue(max_workers=1, worker_id="retry-test-worker")
    monkeypatch.setattr(worker, "_get_job_executor", lambda job_type: executor)
    try:
        response = client.post(
            f"/api/jobs/{original_id}/retry", headers=scoped_setup["a"]["headers"]
        )
        assert response.status_code == 202, response.text
        clone_id = response.json()["job_id"]
        assert _job_row(clone_id)["status"] == "queued"

        worker.start()
        assert executed.wait(timeout=5.0), "the retried job was never claimed"
        deadline = time.monotonic() + 5.0
        while _job_row(clone_id)["status"] != "completed" and time.monotonic() < deadline:
            time.sleep(0.02)
        assert _job_row(clone_id)["status"] == "completed"
    finally:
        worker.stop()
        submit.stop()

    assert executed_ids == [clone_id]
    assert _job_row(original_id)["status"] == "failed"


def test_jobs_offset_and_total_are_scoped_and_stable(client, scoped_setup):
    conn = sqlite3.connect(get_db_path())
    conn.execute("DELETE FROM background_jobs")
    conn.commit()
    conn.close()
    listed_at = datetime.now().isoformat()
    for index in range(5):
        _insert_job(
            f"a-{index}",
            scoped_setup["a"]["id"],
            "failed" if index % 2 == 0 else "completed",
            created_at=listed_at,
        )
    for index in range(3):
        _insert_job(f"b-{index}", scoped_setup["b"]["id"], "failed", created_at=listed_at)

    headers = scoped_setup["a"]["headers"]
    pages = []
    for offset in (0, 2, 4):
        response = client.get("/api/jobs", params={"limit": 2, "offset": offset}, headers=headers)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["total"] == 5
        pages.append([item["id"] for item in body["items"]])
    assert pages == [["a-4", "a-3"], ["a-2", "a-1"], ["a-0"]]

    beyond = client.get("/api/jobs", params={"limit": 2, "offset": 5}, headers=headers)
    assert beyond.json() == {"items": [], "total": 5}

    filtered = client.get(
        "/api/jobs",
        params={"status": "failed", "limit": 1, "offset": 1},
        headers=headers,
    ).json()
    assert filtered["total"] == 3
    assert [item["id"] for item in filtered["items"]] == ["a-2"]

    other = client.get("/api/jobs", headers=scoped_setup["b"]["headers"]).json()
    assert other["total"] == 3
    assert [item["id"] for item in other["items"]] == ["b-2", "b-1", "b-0"]


def test_jobs_active_filter_includes_queued_and_running_with_scoped_paging(client, scoped_setup):
    conn = sqlite3.connect(get_db_path())
    conn.execute("DELETE FROM background_jobs")
    conn.commit()
    conn.close()
    for index, (job_id, owner, status) in enumerate(
        [
            ("a-queued", scoped_setup["a"]["id"], "queued"),
            ("a-running", scoped_setup["a"]["id"], "running"),
            ("a-completed", scoped_setup["a"]["id"], "completed"),
            ("b-running", scoped_setup["b"]["id"], "running"),
        ]
    ):
        _insert_job(
            job_id,
            owner,
            status,
            created_at=f"2026-11-28T12:00:0{index}",
        )

    headers = scoped_setup["a"]["headers"]
    first = client.get(
        "/api/jobs", params={"status": "active", "limit": 1, "offset": 0}, headers=headers
    ).json()
    assert first["total"] == 2
    assert [item["id"] for item in first["items"]] == ["a-running"]

    second = client.get(
        "/api/jobs", params={"status": "active", "limit": 1, "offset": 1}, headers=headers
    ).json()
    assert second["total"] == 2
    assert [item["id"] for item in second["items"]] == ["a-queued"]

    other = client.get(
        "/api/jobs", params={"status": "active"}, headers=scoped_setup["b"]["headers"]
    ).json()
    assert other["total"] == 1
    assert [item["id"] for item in other["items"]] == ["b-running"]


def test_jobs_completed_filter_includes_only_completed_jobs(client, scoped_setup):
    conn = sqlite3.connect(get_db_path())
    conn.execute("DELETE FROM background_jobs")
    conn.commit()
    conn.close()
    _insert_job("a-completed", scoped_setup["a"]["id"], "completed")
    _insert_job("a-failed", scoped_setup["a"]["id"], "failed")
    _insert_job("b-completed", scoped_setup["b"]["id"], "completed")

    body = client.get(
        "/api/jobs", params={"status": "completed"}, headers=scoped_setup["a"]["headers"]
    ).json()

    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == ["a-completed"]


def test_jobs_failed_filter_includes_cancelled_and_excludes_restart_markers(client, scoped_setup):
    conn = sqlite3.connect(get_db_path())
    conn.execute("DELETE FROM background_jobs")
    conn.commit()
    conn.close()
    owner = scoped_setup["a"]["id"]
    _insert_job("a-cancelled", owner, "cancelled", created_at="2026-11-28T12:00:04")
    _insert_job("a-failed", owner, "failed", created_at="2026-11-28T12:00:03")
    _insert_job(
        "a-interrupted-result",
        owner,
        "failed",
        created_at="2026-11-28T12:00:02",
        result={"success": False, "error": INTERRUPTED_BY_RESTART_MARKER},
    )
    _insert_job(
        "a-interrupted-logs",
        owner,
        "cancelled",
        created_at="2026-11-28T12:00:01",
        logs=[INTERRUPTED_BY_RESTART_MARKER],
    )
    _insert_job("b-cancelled", scoped_setup["b"]["id"], "cancelled")

    headers = scoped_setup["a"]["headers"]
    first = client.get(
        "/api/jobs", params={"status": "failed", "limit": 1, "offset": 0}, headers=headers
    ).json()
    assert first["total"] == 2
    assert [item["id"] for item in first["items"]] == ["a-cancelled"]

    second = client.get(
        "/api/jobs", params={"status": "failed", "limit": 1, "offset": 1}, headers=headers
    ).json()
    assert second["total"] == 2
    assert [item["id"] for item in second["items"]] == ["a-failed"]

    other = client.get(
        "/api/jobs", params={"status": "failed"}, headers=scoped_setup["b"]["headers"]
    ).json()
    assert other["total"] == 1
    assert [item["id"] for item in other["items"]] == ["b-cancelled"]


def test_jobs_interrupted_filter_matches_result_and_logs_for_terminal_jobs(client, scoped_setup):
    conn = sqlite3.connect(get_db_path())
    conn.execute("DELETE FROM background_jobs")
    conn.commit()
    conn.close()
    owner = scoped_setup["a"]["id"]
    _insert_job(
        "a-result-error",
        owner,
        "failed",
        created_at="2026-11-28T12:00:06",
        result={"success": False, "error": INTERRUPTED_BY_RESTART_MARKER},
    )
    _insert_job(
        "a-logs",
        owner,
        "cancelled",
        created_at="2026-11-28T12:00:05",
        logs=[f"prefix {INTERRUPTED_BY_RESTART_MARKER} suffix"],
    )
    _insert_job(
        "a-result-message",
        owner,
        "failed",
        created_at="2026-11-28T12:00:04",
        result={"success": False, "message": INTERRUPTED_BY_RESTART_MARKER},
    )
    _insert_job("a-plain-failed", owner, "failed", created_at="2026-11-28T12:00:03")
    _insert_job("a-plain-cancelled", owner, "cancelled", created_at="2026-11-28T12:00:02")
    _insert_job(
        "a-running-marker",
        owner,
        "running",
        created_at="2026-11-28T12:00:01",
        result={"success": False, "error": INTERRUPTED_BY_RESTART_MARKER},
    )
    _insert_job(
        "b-result-error",
        scoped_setup["b"]["id"],
        "failed",
        result={"success": False, "error": INTERRUPTED_BY_RESTART_MARKER},
    )

    headers = scoped_setup["a"]["headers"]
    first = client.get(
        "/api/jobs", params={"status": "interrupted", "limit": 2, "offset": 0}, headers=headers
    ).json()
    assert first["total"] == 3
    assert [item["id"] for item in first["items"]] == ["a-result-error", "a-logs"]

    second = client.get(
        "/api/jobs", params={"status": "interrupted", "limit": 2, "offset": 2}, headers=headers
    ).json()
    assert second["total"] == 3
    assert [item["id"] for item in second["items"]] == ["a-result-message"]


def test_jobs_unknown_status_keeps_exact_match_behavior(client, scoped_setup):
    conn = sqlite3.connect(get_db_path())
    conn.execute("DELETE FROM background_jobs")
    conn.commit()
    conn.close()
    _insert_job("a-paused", scoped_setup["a"]["id"], "paused")
    _insert_job("a-failed", scoped_setup["a"]["id"], "failed")
    _insert_job("b-paused", scoped_setup["b"]["id"], "paused")

    body = client.get(
        "/api/jobs", params={"status": "paused"}, headers=scoped_setup["a"]["headers"]
    ).json()

    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == ["a-paused"]


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 1001}, {"offset": -1}])
def test_jobs_paging_validation(client, scoped_setup, params):
    response = client.get("/api/jobs", params=params, headers=scoped_setup["a"]["headers"])
    assert response.status_code == 422
