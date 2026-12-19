# ReviewIntel Backend — FastAPI + Local Windows PostgreSQL + pgAdmin 4

## 1. Install PostgreSQL 16 & pgAdmin 4 on Windows

Install the official PostgreSQL 16 bundle (includes PostgreSQL Server, `psql`, and **pgAdmin 4**):

```cmd
winget install PostgreSQL.PostgreSQL.16
```

During installation, choose a password for the `postgres` superuser (default port `5432`).

## 2. Create the `reviewintel` Database in pgAdmin 4 (or CMD)

**Option A — Using pgAdmin 4:**
1. Open **pgAdmin 4** from the Windows Start Menu.
2. Expand **Servers → PostgreSQL 16** and enter your `postgres` password.
3. Right-click **Databases → Create → Database...**.
4. Set **Database** name to `reviewintel` and click **Save**.

**Option B — Using Windows CMD (`psql`):**
```cmd
"C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE reviewintel;"
```

## 3. Configure Environment Variables

Copy `backend\.env.example` to `backend\.env` (already created for local development) and update `YOUR_POSTGRES_PASSWORD` and `JWT_SECRET_KEY`:

```env
DATABASE_URL="postgresql+psycopg://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/reviewintel"
JWT_SECRET_KEY="replace-with-a-long-random-secret"
```

## 4. Create Python Virtual Environment & Install Dependencies

From the project root in **VS Code Terminal (CMD or PowerShell)**:

```cmd
python -m venv backend\.venv
backend\.venv\Scripts\activate
pip install -r backend\requirements.txt
```

## 5. Run Alembic Database Migrations & Seed Initial Data

```cmd
cd backend
alembic upgrade head
python seed.py
```

Seeded demo account:
- **Email:** `elena@harborhearth.com`
- **Password:** `demo-password-2026`

## 6. Run Backend Tests

```cmd
cd backend
pytest -v
```

## 7. Run Both Servers (Two Terminals)

**Terminal 1 — FastAPI Backend (`http://127.0.0.1:8000`):**
```cmd
cd backend
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
API docs: `http://127.0.0.1:8000/docs`

**Terminal 2 — React / Vite Frontend (`http://localhost:5173`):**
```cmd
npm run dev
```
