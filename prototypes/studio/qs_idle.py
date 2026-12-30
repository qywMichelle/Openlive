"""Opt-in, bounded idle requests for one QS session. Never replay room data."""

from http.client import HTTPException
from threading import Event, Lock, Thread
from time import monotonic, time
from urllib.error import HTTPError

import llm


class WarmQS:
    def __init__(self, model, *, idle_seconds=5400, lifetime_seconds=28800):
        if not isinstance(model, llm.ChatModel) or model.provider != "qs":
            raise ValueError("Expected a QS model")
        if not 1 <= idle_seconds <= 28800 or not 1 <= lifetime_seconds <= 28800:
            raise ValueError("Invalid QS idle or lifetime interval")
        self._model = model
        self._idle = idle_seconds
        self._lifetime = lifetime_seconds
        self._lock = Lock()
        self._cancel = Event()
        self._state = "idle"
        self._active = self._pings = 0

    @property
    def name(self):
        return self._model.name

    def start(self):
        with self._lock:
            if self._state != "idle":
                return
            self._state = "running"
            self._due = monotonic() + self._idle
            self._deadline = monotonic() + self._lifetime
            self._expires = time() + self._lifetime
            Thread(target=self._run, name="qs-idle", daemon=True).start()

    def _finish(self, state):
        with self._lock:
            if not self._cancel.is_set():
                self._state = state
                self._cancel.set()

    def stop(self):
        self._finish("stopped")

    def status(self):
        with self._lock:
            return {"state": self._state, "pings": self._pings}

    def _failure(self, error):
        if isinstance(error, HTTPError) and error.code in (401, 403):
            self._finish("auth")
        else:
            self._finish("failed")

    def complete(self, cue, prompt):
        with self._lock:
            self._active += 1
        try:
            return self._model.complete(cue, prompt)
        except Exception as error:
            self._failure(error)
            raise
        finally:
            with self._lock:
                self._active -= 1
                self._due = monotonic() + self._idle

    def _run(self):
        while not self._cancel.is_set():
            with self._lock:
                now = monotonic()
                # Bound lifetime across both system sleep and changes to the wall clock.
                remaining = min(self._deadline - now, self._expires - time())
                delay = self._idle if self._active else self._due - now
            if remaining <= 0:
                self._finish("expired")
                return
            if delay > 0:
                self._cancel.wait(min(delay, remaining))
                continue

            # The foreground never waits on a network call made by this thread.
            if self._cancel.is_set():
                return
            try:
                body = llm.post(
                    self._model.url,
                    {"api-key": self._model.key},
                    {
                        "model": self.name,
                        **self._model.generation_options(),
                        "messages": [{"role": "user", "content": "只回复OK"}],
                        "max_tokens": 8,
                    },
                )
                text = body["choices"][0]["message"]["content"]
                if not isinstance(text, str) or not text.strip():
                    raise ValueError("Invalid QS idle response")
                self._model.check_public(text)
            except (
                OSError,
                HTTPException,
                ValueError,
                TypeError,
                LookupError,
                RecursionError,
            ) as error:
                if isinstance(error, HTTPError):
                    error.close()
                self._failure(error)
                return
            with self._lock:
                if self._cancel.is_set():
                    return
                self._pings += 1
                self._due = monotonic() + self._idle
