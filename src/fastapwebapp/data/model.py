# data/model.py
from datetime import datetime, timezone
from typing import List, Optional
from sqlmodel import SQLModel, Field, Relationship
from sqlalchemy import String, Text, LargeBinary, Column
from sqlalchemy.dialects.postgresql import JSONB 

# =====================================================================
# 1. SENTENCE MODEL
# =====================================================================
class Sentence(SQLModel, table=True): 
    __tablename__ = "sentence"

    id: Optional[int] = Field(default=None, primary_key=True)
    
    # Text content mapped to PostgreSQL long Text type
    text_content: str = Field(sa_column=Column(Text, nullable=False))
    
    # Binary media and paths
    audio_bytes: Optional[bytes] = Field(default=None, sa_column=Column(LargeBinary, nullable=True)) 
    mp3_file_path: Optional[str] = Field(default=None, sa_column=Column(String(500), nullable=True))
    
    # Complex JSON trees mapped using native PostgreSQL JSONB columns
    original_sentence_json: Optional[dict] = Field(default=None, sa_column=Column(JSONB, nullable=True))
    modified_sentence_json: Optional[dict] = Field(default=None, sa_column=Column(JSONB, nullable=True))
    
    # Tracking parameters
    version: int = Field(default=1)
    
    # Force timezone tracking into the default factory loop to clear the ValueError
    modified_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    modified_by: Optional[str] = Field(default=None, max_length=100)

    # Relationships linked seamlessly across tables
    words: List["Word"] = Relationship(back_populates="sentence", cascade_delete=True)
    history_records: List["SentenceHistory"] = Relationship(back_populates="sentence", cascade_delete=True)


# =====================================================================
# 2. WORD MODEL
# =====================================================================
class Word(SQLModel, table=True):
    __tablename__ = "words"
    
    id: Optional[int] = Field(default=None, primary_key=True)
    sentence_id: int = Field(foreign_key="sentence.id", ondelete="CASCADE")
    
    text_content: str = Field(max_length=100, nullable=False)
    word_order: int = Field(nullable=False)
    audio_bytes: Optional[bytes] = Field(default=None, sa_column=Column(LargeBinary, nullable=True))
    mp3_file_path: Optional[str] = Field(default=None, sa_column=Column(String(500), nullable=True))
    
    # Relationships
    sentence: "Sentence" = Relationship(back_populates="words")
    history_records: List["WordHistory"] = Relationship(back_populates="word", cascade_delete=True)


# =====================================================================
# 3. SENTENCE HISTORY MODEL
# =====================================================================
class SentenceHistory(SQLModel, table=True):
    __tablename__ = "sentence_history"
    
    id: Optional[int] = Field(default=None, primary_key=True)
    sentence_id: int = Field(foreign_key="sentence.id", ondelete="CASCADE")
    text_content: str = Field(sa_column=Column(Text, nullable=False))
    version: int = Field(default=1)
    
    # Relationships
    sentence: "Sentence" = Relationship(back_populates="history_records")


# =====================================================================
# 4. WORD HISTORY MODEL
# =====================================================================
class WordHistory(SQLModel, table=True):
    __tablename__ = "word_history"
    
    id: Optional[int] = Field(default=None, primary_key=True)
    word_id: int = Field(foreign_key="words.id", ondelete="CASCADE")
    text_content: str = Field(max_length=100, nullable=False)
    version: int = Field(default=1)
    
    # Relationships
    word: "Word" = Relationship(back_populates="history_records")


# =====================================================================
# 5. STORY MODEL 
# =====================================================================
class Story(SQLModel, table=True):
    __tablename__ = "story"

    id: Optional[int] = Field(default=None, primary_key=True)
    story_name: str = Field(max_length=100, nullable=False)    
    serial_number: int = Field(nullable=True) 
    story_absolute_folderpath: Optional[str] = Field(default=None, sa_column=Column(String(500), nullable=True))

    # Tracking parameters
    version: int = Field(default=1)                             
    modified_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    modified_by: Optional[str] = Field(default=None, max_length=100)

    # One Story has many Chapters
    chapters: List["Chapter"] = Relationship(back_populates="story", cascade_delete=True)
    # One Story has many AudioChapters
    audio_chapters: List["AudioChapter"] = Relationship(back_populates="story", cascade_delete=True)


# =====================================================================
# 6. CHAPTER MODEL 
# =====================================================================
class Chapter(SQLModel, table=True):
    __tablename__ = "chapters"

    id: Optional[int] = Field(default=None, primary_key=True)
    chapter_name: str = Field(max_length=100, nullable=False)  
    serial_number: int = Field(nullable=True) 
    chapter_absolute_folderpath: Optional[str] = Field(default=None, sa_column=Column(String(500), nullable=True))

    # Connects each chapter row to its parent story row
    story_id: int = Field(foreign_key="story.id", nullable=False)

    # Tracking parameters
    version: int = Field(default=1)                             
    modified_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    modified_by: Optional[str] = Field(default=None, max_length=100)

    # Relationships       
    story: "Story" = Relationship(back_populates="chapters")
    
    # FIX: Changed back_populates from "chapters" to "chapter" to match AudioChapter property
    audio_chapters: List["AudioChapter"] = Relationship(back_populates="chapter", cascade_delete=True)


# =====================================================================
# 7. AUDIO CHAPTER MODEL 
# =====================================================================
class AudioChapter(SQLModel, table=True):
    __tablename__ = "audio_chapters"

    id: Optional[int] = Field(default=None, primary_key=True)

    # Foreign Keys pointing to explicit schema table names
    story_id: Optional[int] = Field(default=None, foreign_key="story.id") 
    chapter_id: Optional[int] = Field(default=None, foreign_key="chapters.id") 
    
    serial_number: int = Field(nullable=True) 
    audio_absolute_filepath: Optional[str] = Field(default=None, sa_column=Column(String(500), nullable=True))

    version: int = Field(default=1)                             
    modified_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    modified_by: Optional[str] = Field(default=None, max_length=100)

    # Clean mappings back to parent structures
    story: "Story" = Relationship(back_populates="audio_chapters")
    chapter: "Chapter" = Relationship(back_populates="audio_chapters")


# =====================================================================
# 8. IMAGE METADATA MODEL
# =====================================================================
class ImageMetadata(SQLModel, table=True):
    __tablename__ = "image_metadata"

    id: Optional[int] = Field(default=None, primary_key=True)

    title: str = Field(sa_column=Column(Text, nullable=False), default="")
    short_brief: str = Field(sa_column=Column(Text, nullable=False), default="")

    version: int = Field(default=1)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    modified_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    modified_by: Optional[str] = Field(default=None, max_length=100)


class MagicLensOperation(SQLModel, table=True):
    __tablename__ = "MagicLensOperation"

    id: Optional[int] = Field(default=None, primary_key=True)
    r: int = Field(nullable=False)
    g: int = Field(nullable=False)
    b: int = Field(nullable=False)
    sequence: int = Field(nullable=False, index=True)
    image_name: str = Field(sa_column=Column(String(255), nullable=False, index=True))
    width: int = Field(nullable=False)
    height: int = Field(nullable=False)
    polygon: str = Field(sa_column=Column(Text, nullable=False))
    image: bytes = Field(sa_column=Column(LargeBinary, nullable=False))


# =====================================================================
# 8. IMAGE METADATA MODEL
# =====================================================================
class ChatSession(SQLModel, table=True):
    __tablename__ = "chat_sessions"

    id: Optional[int] = Field(default=None, primary_key=True)
    session_token: str = Field(index=True, unique=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    messages: List["ChatMessage"] = Relationship(
        back_populates="session",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"}
    )

class ChatMessage(SQLModel, table=True):
    __tablename__ = "chat_messages"

    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="chat_sessions.id", ondelete="CASCADE")
    role: str  # "user" or "model"
    content: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    session: Optional[ChatSession] = Relationship(back_populates="messages")
