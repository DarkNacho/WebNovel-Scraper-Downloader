import re
from typing import ClassVar

from pydantic import BaseModel, ValidationInfo, field_validator


def clean_text(text: str) -> str:
    # Remove unwanted characters and clean the description
    text = text.replace("\\", "")
    text = text.replace("\r\n", "\n")  # Normalize Windows newlines to \n
    text = re.sub(r"[ \t]+", " ", text)  # Collapse spaces and tabs only
    text = re.sub(r"\n+", "\n", text)    # Collapse multiple newlines to one
    return text.strip()


class BaseModelClean(BaseModel):
    # Fields kept as they come (e.g. chapter text, where backslashes and blank
    # lines are real content); only their line endings are normalized.
    RAW_FIELDS: ClassVar[frozenset] = frozenset()

    @field_validator("*", mode="before")
    def clean_strings(cls, v, info: ValidationInfo):
        if info.field_name in cls.RAW_FIELDS:
            return v.replace("\r\n", "\n") if isinstance(v, str) else v
        if isinstance(v, str):
            return clean_text(v)
        if isinstance(v, dict):
            return {
                k: clean_text(val) if isinstance(val, str) else val
                for k, val in v.items()
            }
        return v


class BaseChapter(BaseModelClean):
    chapterId: str
    chapterName: str
    chapterIndex: int
    preChapterId: str
    preChapterName: str
    nextChapterId: str
    nextChapterName: str
    isAuth: int
    chapterLevel: int
    userLevel: int
    publishTime: int
    updateTime: int


class BaseInfo(BaseModelClean):
    name: str = None
    cover: str = None
    authorName: str
    languageCode: int
    languageName: str
    description: str
    firstChapterId: str
    firstChapterName: str
    synopsis: str = None
    tags: list[str] = []