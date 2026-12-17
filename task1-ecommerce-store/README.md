# Plainfield Goods - Simple E-commerce Store (Task 1)

Frontend: HTML, CSS, JavaScript   |   Backend: Node.js + Express.js   |   Database: JSON file (products, users, orders)

## Features
- Product listings with search, category filter and sorting
- Product details page (specs, stock status, quantity picker, related products)
- Shopping cart (add, change quantity, remove, saved between visits)
- User registration and login (passwords hashed with bcrypt, JWT sessions)
- Checkout and order processing (shipping details, payment choice, stock check and deduction)
- Order history for each user
- Prices and totals are recalculated on the server, never trusted from the browser

## Option 1: Just open it (quickest)
Open `frontend/index.html` in your browser. Everything works in demo mode: the
database is stored in your browser (localStorage).

## Option 2: Full stack with the real backend
1. Install Node.js (v16 or newer): https://nodejs.org
2. In a terminal:
       cd backend
       npm install
       npm start
3. Open http://localhost:3000

The footer badge shows which mode you are in. If you open `frontend/index.html`
while the server is running, it connects to the server automatically.

## API
| Method | Endpoint             | Auth | Purpose                      |
|--------|----------------------|------|------------------------------|
| GET    | /api/products        | no   | List products (search, category, sort) |
| GET    | /api/products/:id    | no   | Product details              |
| POST   | /api/auth/register   | no   | Create an account            |
| POST   | /api/auth/login      | no   | Log in, returns token        |
| GET    | /api/auth/me         | yes  | Current user                 |
| POST   | /api/orders          | yes  | Place an order               |
| GET    | /api/orders          | yes  | List your orders             |

Data lives in `backend/data/db.json` (created on first run). Delete it to reset.

## Project structure
    backend/   server.js, package.json, data/products.seed.json
    frontend/  index.html, css/style.css, js/api.js, js/app.js, js/products-data.js
