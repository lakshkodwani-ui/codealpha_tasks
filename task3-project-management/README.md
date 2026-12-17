# Tasklane - Project Management Tool (Task 3)

A collaborative tool similar to Trello / Asana.
Frontend: HTML, CSS, JavaScript | Backend: Node.js + Express.js + WebSockets | Database: JSON file

## Features
- Authentication: register / login (bcrypt password hashing, JWT sessions)
- Group projects: create projects, invite teammates by email, owner can edit, delete and remove members
- Project boards with task cards in 4 columns: To do, In progress, In review, Done
- Drag and drop cards between and within columns (or change status in the task window)
- Assign tasks to project members, set priority and due date (overdue dates highlighted)
- Comment and communicate inside each task
- Search tasks and filter "Assigned to me"
- BONUS: real-time updates and notifications over WebSockets
  - boards, comments and task changes appear instantly for everyone in the project
  - notification bell for: assigned to you, comments on your tasks, tasks moved, added/removed from a project

## Option 1: Just open it (quickest)
Open `frontend/index.html` in your browser. Demo mode: the database lives in your browser.
Use the "Log in as Alex" / "Log in as Sam" buttons.
To see real-time updates, open the page in TWO tabs and log in as different users.

## Option 2: Full stack (Express + WebSocket + file database)
1. Install Node.js 16 or newer: https://nodejs.org
2. In a terminal:
       cd backend
       npm install
       npm start
3. Open http://localhost:3000 (demo accounts alex@demo.com / sam@demo.com, password demo123, are created on first run)

The footer shows which mode is active. If the server is running, `frontend/index.html`
opened from disk connects to it automatically.

## REST API (all except auth need `Authorization: Bearer <token>`)
| Method | Endpoint                          | Purpose                          |
|--------|-----------------------------------|----------------------------------|
| POST   | /api/auth/register, /api/auth/login | Create account / log in        |
| GET    | /api/auth/me                      | Current user                     |
| GET/POST | /api/projects                   | List / create projects           |
| GET/PUT/DELETE | /api/projects/:id         | Board data / edit / delete       |
| POST   | /api/projects/:id/members         | Add member by email              |
| DELETE | /api/projects/:id/members/:userId | Remove member (owner)            |
| POST   | /api/projects/:id/tasks           | Create task                      |
| GET/PUT/DELETE | /api/tasks/:id            | Task details + comments / edit / delete |
| POST   | /api/tasks/:id/move               | Move task {status, index}        |
| POST   | /api/tasks/:id/comments           | Add comment                      |
| GET    | /api/notifications                | List notifications               |
| POST   | /api/notifications/read           | Mark read ({id} or all)          |

WebSocket: `ws://localhost:3000/ws?token=<jwt>` pushes `project` and `notification` events.

## Structure
    backend/   server.js, package.json, data/ (db.json is created on first run; delete it to reset)
    frontend/  index.html, css/style.css, js/core.js (business rules, shared by both modes), js/api.js, js/app.js

Note: drag and drop works with a mouse. On touch screens, open a card and change its Status instead.
