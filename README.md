# HardwareHub: Lizafe Hardware Ordering and Inventory System

Node.js + Express + PostgreSQL. Ang frontend ay nasa `public/index.html`.

## Kailangan
- Node.js (naka-install na)
- PostgreSQL (naka-install na) at ang password ng `postgres` user

## Setup (isang beses lang)
1. Gumawa ng database na `hardwarehub`. Sa pgAdmin: right-click Databases > Create > Database.
   O sa SQL Shell (psql): `CREATE DATABASE hardwarehub;`
2. Kopyahin ang `.env.example` at pangalanan itong `.env`. Palitan ang `YOUR_PASSWORD` ng password mo sa PostgreSQL.
3. Sa terminal ng VS Code (Ctrl + `), sa loob ng folder na ito:
   ```
   npm install
   npm run setup
   npm start
   ```
4. Buksan ang http://localhost:3000 sa browser.

## Mga account
- **Admin:** username `admin`, password `admin123` (piliin ang "Administrator" sa login)
- **Customer:** mag-Register sa app, tapos mag-log in gamit ang email at password na ginawa mo (hindi bababa sa 6 na character)

## Paano gumagana
- Ang mga password ay naka-hash (bcrypt). Ang login ay gumagamit ng JWT token.
- Kapag nag-order ang customer, ibinabawas agad sa stock. Hindi pwedeng umorder nang higit sa available.
- Soft delete ang pagbura ng item (naka-hide lang), para hindi masira ang history ng mga order.
- Ang admin dashboard ay kinukuha ang revenue at sales by category mula sa Approved at Completed na mga order.

## Mga file
- `server.js`: API at logic
- `schema.sql`: mga table ng database
- `setup.js`: gumagawa ng mga table, admin account, at sample products
- `public/index.html`: ang interface

## Kung may error
- `password authentication failed`: mali ang password sa `.env`
- `database "hardwarehub" does not exist`: hindi pa nagagawa ang database (step 1)
- `EADDRINUSE`: ginagamit na ang port 3000. Palitan ang `PORT` sa `.env`
