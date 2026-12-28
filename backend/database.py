from pathlib import Path
import os

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.schema import CreateIndex
from sqlalchemy.orm import sessionmaker, declarative_base

DATABASE_PATH = Path(__file__).resolve().parent / "jurisglobal.db"
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATABASE_PATH.as_posix()}")

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()


if DATABASE_URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _configure_sqlite(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()


def _column_ddl(column) -> str:
    """Build a safe ADD COLUMN clause for columns added to legacy tables."""
    col_type = column.type.compile(engine.dialect)
    statement = f'ALTER TABLE "{column.table.name}" ADD COLUMN "{column.name}" {col_type}'
    if column.default is not None and callable(column.default.arg):
        value = column.default.arg()
        if isinstance(value, bool):
            literal = "1" if value else "0"
        elif isinstance(value, (int, float)):
            literal = str(value)
        else:
            literal = "'" + str(value).replace("'", "''") + "'"
        statement += f" NOT NULL DEFAULT {literal}"
    elif column.nullable is False:
        statement += " NOT NULL"
    return statement


def _ensure_table_schema(inspector, table) -> None:
    table_name = table.name
    existing_columns = {
        column["name"] for column in inspector.get_columns(table_name)
    }
    with engine.begin() as connection:
        for column in table.columns:
            if column.name not in existing_columns:
                connection.execute(text(_column_ddl(column)))

        existing_indexes = {
            index["name"]: index for index in inspector.get_indexes(table_name)
        }
        expected_indexes = {
            index.name: index for index in table.indexes
        }

        # Drop indexes that no longer match the model before recreating them.
        for name, index in expected_indexes.items():
            current = existing_indexes.get(name)
            if current is None:
                continue
            current_columns = current["column_names"]
            expected_columns = [column.name for column in index.columns]
            if current["unique"] == index.unique and current_columns == expected_columns:
                continue
            if index.unique:
                columns_sql = ", ".join(f'"{col}"' for col in expected_columns)
                duplicates = connection.execute(
                    text(
                        f'SELECT "{expected_columns[0]}" FROM "{table_name}" '
                        f'GROUP BY {columns_sql} HAVING COUNT(*) > 1 LIMIT 1'
                    )
                ).first()
                if duplicates is not None:
                    raise RuntimeError(
                        f"Cannot make {name} unique: duplicate values exist in "
                        f"{table_name}. Clean up the duplicates and restart."
                    )
            connection.execute(text(f'DROP INDEX "{name}"'))
            existing_indexes.pop(name, None)

        for name, index in expected_indexes.items():
            if name not in existing_indexes:
                connection.execute(CreateIndex(index))


def ensure_schema() -> None:
    """Create tables and bring legacy SQLite databases up to the current schema."""
    import models  # noqa: F401  (register tables even when called standalone)

    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)
    for table in Base.metadata.sorted_tables:
        if table.name in inspector.get_table_names():
            _ensure_table_schema(inspector, table)


def ensure_legacy_user_columns() -> None:
    """Backwards-compatible alias kept for callers using the old helper name."""
    ensure_schema()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
