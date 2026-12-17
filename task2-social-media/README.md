# Pebble - Mini Social Media App (Task 2)

Frontend: HTML, CSS, JavaScript | Backend: Node.js + Express.js | Database: JSON file (users, posts, comments, likes, follows)

## Features
- User profiles: name, @handle, bio, avatar colour, join date, post / follower / following counts, edit profile
- Posts (280 characters) with live character counter, @mentions that link to profiles, delete your own posts
- Comments on every post (post authors and comment authors can delete comments)
- Like / unlike
- Follow / unfollow, followers and following lists, "Who to follow" suggestions
- Home feed (you + people you follow), Explore (everyone), people search
- Register / login (bcrypt password hashing, JWT sessions), validation on both sides

## Option 1: Just open it
Open `frontend/index.html`. Demo mode stores data in your browser. Use the demo buttons
(Maya, Jonas, Priya) or create an account. Each browser tab can be logged in as a different user.

## Option 2: Full stack with the Express backend
1. Install Node.js 16+ (https://nodejs.org)
2. Terminal:
       cd backend
       npm install
       npm start
3. Open http://localhost:3000   (demo accounts maya@demo.com, jonas@demo.com, priya@demo.com, leo@demo.com / password demo123)

## REST API (everything except register/login needs `Authorization: Bearer <token>`)
| Method | Endpoint | Purpose |
|---|---|---|
| POST | /api/auth/register, /api/auth/login | Create account / log in |
| GET | /api/feed, /api/explore | Home feed / all posts |
| POST | /api/posts | Create post |
| GET / DELETE | /api/posts/:id | Post + comments / delete own post |
| POST | /api/posts/:id/like | Toggle like |
| POST | /api/posts/:id/comments | Add comment |
| DELETE | /api/comments/:id | Delete comment |
| GET | /api/users/:handle | Profile and posts |
| PUT | /api/profile | Edit your profile |
| POST / DELETE | /api/users/:handle/follow | Follow / unfollow |
| GET | /api/users/:handle/followers, /following | Connections |
| GET | /api/users/search?q=, /api/users/suggestions | Search, suggestions |

## Structure
    backend/   server.js, package.json, data/ (db.json created on first run; delete it to reset)
    frontend/  index.html, css/style.css, js/core.js (shared business rules), js/api.js, js/app.js
