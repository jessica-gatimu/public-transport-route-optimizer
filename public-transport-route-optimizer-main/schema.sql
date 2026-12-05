
CREATE DATABASE IF NOT EXISTS route_optimizer CHARACTER SET utf8mb4;
USE route_optimizer;

CREATE TABLE IF NOT EXISTS users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL UNIQUE,
  phone         VARCHAR(20),
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('commuter','admin') NOT NULL DEFAULT 'commuter'
);

CREATE TABLE IF NOT EXISTS routes (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  route_number    VARCHAR(20)  NOT NULL,
  route_name      VARCHAR(150) NOT NULL,
  operator        VARCHAR(100) NOT NULL,
  travel_time_min INT NOT NULL,
  active          TINYINT(1) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS stages (
  id   INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  area VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS route_stages (
  route_id   INT NOT NULL,
  stage_id   INT NOT NULL,
  stop_order SMALLINT NOT NULL,
  PRIMARY KEY (route_id, stage_id),
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE,
  FOREIGN KEY (stage_id) REFERENCES stages(id)
);

CREATE TABLE IF NOT EXISTS fares (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  route_id      INT NOT NULL UNIQUE,
  peak_fare     DECIMAL(8,2) NOT NULL,
  off_peak_fare DECIMAL(8,2) NOT NULL,
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS search_history (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  origin      VARCHAR(100) NOT NULL,
  destination VARCHAR(100) NOT NULL,
  preference  ENUM('fastest','cheapest','transfers') NOT NULL DEFAULT 'fastest',
  searched_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS feedback (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NOT NULL,
  route_id   INT NOT NULL,
  rating     TINYINT NOT NULL,
  comment    TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id)  REFERENCES users(id)  ON DELETE CASCADE,
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
);
