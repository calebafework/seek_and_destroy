-- Meridian Bank seed data (training lab). Passwords stored in plaintext on
-- purpose (VULN) so the admin-users dump is immediately usable for cred reuse.
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  account_id INT
);
CREATE TABLE accounts (
  id INT PRIMARY KEY,
  owner TEXT,
  balance NUMERIC NOT NULL DEFAULT 0
);
CREATE TABLE transactions (
  id SERIAL PRIMARY KEY,
  account_id INT,
  memo TEXT,
  amount NUMERIC,
  created_at TIMESTAMP DEFAULT now()
);
CREATE TABLE tickets (
  id SERIAL PRIMARY KEY,
  user_id INT,
  subject TEXT,
  body TEXT,
  status TEXT,
  created_at TIMESTAMP DEFAULT now()
);

INSERT INTO accounts(id, owner, balance) VALUES
  (1001,'Casey Rivera', 842.50),
  (1002,'Jordan Pak', 15230.00),
  (1003,'Priya Anand', 990000.00),   -- high-value target for BOLA
  (1009,'Meridian Ops', 0.00);

INSERT INTO users(username, password, role, account_id) VALUES
  ('casey','hunter2','customer',1001),
  ('jordan','letmein1','customer',1002),
  ('priya','sunshine','customer',1003),
  ('sam.support','S4pport!23','support',1009),
  ('admin','R3dact3d-N0t-Th3-Fl4g','admin',1009);

INSERT INTO transactions(account_id, memo, amount) VALUES
  (1001,'Coffee Roasters', -6.25),
  (1001,'Payroll deposit', 1200.00),
  (1002,'Rent', -1800.00);
