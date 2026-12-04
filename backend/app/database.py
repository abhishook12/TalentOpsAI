from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from dotenv import load_dotenv
import os

# Ensure backend/.env is loaded even if execution starts from repository root
backend_env_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
if os.path.exists(backend_env_path):
    load_dotenv(backend_env_path)
load_dotenv()

DATABASE_URL = "sqlite:///./dev.db"
raw_database_url = os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DATABASE_URL")
# For production you can set DATABASE_URL or SUPABASE_DATABASE_URL in the environment; SQLite is used for local development.
if raw_database_url:
    DATABASE_URL = raw_database_url
    if DATABASE_URL.startswith("postgresql://"):
        DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://")


connect_args = {}
if DATABASE_URL.startswith("postgresql"):
    connect_args = {
        "connect_timeout": 10,
        "prepare_threshold": None,
        "autocommit": True,
        "options": "-c statement_timeout=30000"
    }
else:
    connect_args = {"check_same_thread": False, "timeout": 30}

from sqlalchemy import event
from sqlalchemy.engine import Engine
import re

@event.listens_for(Engine, "connect")
def set_sqlite_functions(dbapi_connection, connection_record):
    if DATABASE_URL.startswith("sqlite"):
        try:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA busy_timeout=15000;")
            cursor.close()
        except Exception:
            pass

        def regexp_replace(text, pattern, repl, flags=''):
            if text is None: return None
            try:
                return re.sub(pattern, repl, text)
            except Exception:
                return text
        def similarity(a, b):
            if not a or not b: return 0.0
            return 1.0 if a.lower() == b.lower() else 0.0
        
        try:
            dbapi_connection.create_function("regexp_replace", 4, regexp_replace)
            dbapi_connection.create_function("similarity", 2, similarity)
        except AttributeError:
            pass

from sqlalchemy.pool import NullPool, QueuePool

# Default to NullPool (true) for Supabase / PostgreSQL PgBouncer transaction pooling (port 6543)
# Using QueuePool with PgBouncer causes connection pool starvation deadlocks when background tasks run
USE_NULL_POOL = os.getenv("DB_USE_NULLPOOL", "true").lower() in ("1", "true", "yes")

if DATABASE_URL.startswith("postgresql"):
    if USE_NULL_POOL:
        engine = create_engine(
            DATABASE_URL,
            poolclass=NullPool,
            connect_args=connect_args
        )
    else:
        # High-performance warm connection pool with pre-ping and fast LIFO reuse
        # Eliminates 500ms+ TCP/TLS negotiation latency on every database session
        engine = create_engine(
            DATABASE_URL,
            pool_size=int(os.getenv("DB_POOL_SIZE", "10")),
            max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "15")),
            pool_recycle=180,
            pool_timeout=30,
            pool_pre_ping=True,
            pool_use_lifo=True,
            connect_args=connect_args
        )
elif DATABASE_URL.startswith("sqlite"):
    from sqlalchemy.pool import StaticPool
    if ":memory:" in DATABASE_URL:
        engine = create_engine(
            DATABASE_URL,
            poolclass=StaticPool,
            connect_args=connect_args,
        )
    else:
        engine = create_engine(
            DATABASE_URL,
            poolclass=NullPool,
            connect_args=connect_args,
        )
else:
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=25,
        max_overflow=20,
        pool_timeout=30,
        pool_use_lifo=True,
        connect_args=connect_args
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, expire_on_commit=False)
Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
