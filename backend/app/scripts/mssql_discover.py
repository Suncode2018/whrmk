"""Read-only MSSQL Schema Discovery script for WHRMK.

Reads MSSQL_* variables strictly from backend/.env (never logs passwords).
Run from c:\\code\\whrmk\\backend:
    .\\.venv\\Scripts\\python.exe -m app.scripts.mssql_discover
"""

import os
from pathlib import Path
from dotenv import load_dotenv
import pyodbc

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(dotenv_path=ENV_FILE)

SKIP_DBS = {"master", "tempdb", "model", "msdb"}


def _build_conn_str(database: str = "master") -> tuple[str, str]:
    server = os.getenv("MSSQL_SERVER", "127.0.0.1").strip()
    port = os.getenv("MSSQL_PORT", "1433").strip()
    driver = os.getenv("MSSQL_DRIVER", "ODBC Driver 18 for SQL Server").strip()
    username = os.getenv("MSSQL_USERNAME", "").strip()
    password = os.getenv("MSSQL_PASSWORD", "")
    encrypt = os.getenv("MSSQL_ENCRYPT", "yes").strip()
    trust_cert = os.getenv("MSSQL_TRUST_SERVER_CERT", "yes").strip()

    if not username or not password:
        raise RuntimeError(
            "Missing MSSQL_USERNAME or MSSQL_PASSWORD in backend/.env. "
            "Please copy settings from backend/.env.mssql.example into backend/.env."
        )

    server_part = f"{server},{port}" if port and "\\" not in server and "," not in server else server
    conn_str = (
        f"DRIVER={{{driver}}};"
        f"SERVER={server_part};"
        f"DATABASE={database};"
        f"UID={username};"
        f"PWD={password};"
        f"Encrypt={encrypt};"
        f"TrustServerCertificate={trust_cert};"
    )
    return conn_str, server_part


def discover() -> None:
    target_db = os.getenv("MSSQL_DATABASE", "").strip()
    conn_str, server_label = _build_conn_str(database=target_db or "master")
    print(f"Connecting (read-only) to MSSQL server: {server_label} ...")

    with pyodbc.connect(conn_str, timeout=10, readonly=True) as conn:
        cur = conn.cursor()
        if target_db:
            dbs = [target_db]
        else:
            cur.execute(
                "SELECT name FROM sys.databases WHERE state_desc = 'ONLINE' ORDER BY name"
            )
            dbs = [row[0] for row in cur.fetchall() if row[0].lower() not in SKIP_DBS]

        print(f"Found {len(dbs)} user database(s): {', '.join(dbs) if dbs else '(none)'}\n")

        for db in dbs:
            print(f"=== Database: {db} ===")
            db_conn_str, _ = _build_conn_str(database=db)
            with pyodbc.connect(db_conn_str, timeout=10, readonly=True) as db_conn:
                dcur = db_conn.cursor()
                dcur.execute(
                    """
                    SELECT
                        s.name AS schema_name,
                        t.name AS table_name,
                        SUM(CASE WHEN p.index_id IN (0, 1) THEN p.rows ELSE 0 END) AS approx_rows
                    FROM sys.tables t
                    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
                    LEFT JOIN sys.partitions p ON t.object_id = p.object_id
                    GROUP BY s.name, t.name
                    ORDER BY s.name, t.name
                    """
                )
                tables = dcur.fetchall()
                if not tables:
                    print("  (no tables)")
                    continue
                for schema_name, table_name, approx_rows in tables:
                    print(f"  - {schema_name}.{table_name} ({int(approx_rows or 0):,} rows)")
            print()


if __name__ == "__main__":
    discover()
