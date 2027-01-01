from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

USERNAME = r"^[A-Za-z0-9_.@-]+$"


class Strict(BaseModel):
    # A client can never smuggle in fields such as role, success or fail_count.
    model_config = ConfigDict(extra="forbid")


class LoginRequest(Strict):
    username: str = Field(min_length=1, max_length=64, pattern=USERNAME)
    password: str = Field(min_length=1, max_length=128)


class ReasonRequest(Strict):
    reason: str = Field(min_length=5, max_length=200)


class NoteRequest(Strict):
    note: str = Field(default="", max_length=200)


class UnlockRequest(Strict):
    username: str = Field(min_length=1, max_length=64, pattern=USERNAME)
    message: str = Field(default="", max_length=280)
