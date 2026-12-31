# JNV Dharwad online attendance: setup

You need: a GitHub account, a Neon account, a Render account, and Wi-Fi with internet (2.4 GHz).

## 1. Database (Neon) - keeps your data
1. Sign up at https://neon.com and create a project. Region: Singapore.
2. Click **Connect** and copy the connection string (starts with `postgresql://`). Keep it secret.

## 2. Upload the website (GitHub)
1. Unzip `jnv_cloud_website.zip`.
2. At https://github.com click **New repository**, name `jnv-attendance`, choose **Private**, create.
3. Click **uploading an existing file** and drag in everything inside the unzipped folder, including the `public` folder. Click **Commit changes**.

## 3. Put it online (Render)
1. Sign up at https://render.com using your GitHub account.
2. **New > Web Service**, pick `jnv-attendance`.
3. Language: Node. Region: Singapore. Build command: `npm install`. Start command: `npm start`. Instance type: **Free**.
4. Add 3 environment variables:

| Name | Value |
|---|---|
| DATABASE_URL | the Neon connection string |
| ADMIN_PASSWORD | your dashboard password, 8 or more characters |
| DEVICE_KEY | 30 random letters and numbers that you make up |

5. Click **Deploy**. When it shows **Live**, copy the address (like `https://jnv-attendance.onrender.com`).
6. Open it and log in with ADMIN_PASSWORD.

## 4. ESP32
1. Open `nfc_cloud.ino` in Arduino IDE.
2. Fill WIFI_SSID, WIFI_PASS, SERVER_URL (your Render address) and DEVICE_KEY (exactly the same as on Render).
3. Board: ESP32 Dev Module. Upload. If upload fails, hold the BOOT button when "Connecting..." appears and use upload speed 115200.
4. The OLED shows a small dot at the top right when it is online.

## 5. Add the cards
Log in, open **People**, tap a new card on the reader, type the name, save. Then set class timings in **Time & settings**.

## Running 18 hours a day
- Use a good 5V 2A adapter and a short, thick USB cable.
- When power returns, the ESP32 starts by itself and reconnects.
- If only the internet fails, taps are saved in the ESP32 and sent later with their real time.
- If the power was cut AND there is no internet, the ESP32 does not know the time, so it cannot record.
  A DS3231 clock module fixes this (VCC to 3V3, GND to GND, SDA to 21, SCL to 22). No code change.
- For no interruption at all, use a UPS or a power bank that can charge and supply at the same time,
  for both the ESP32 and the Wi-Fi router.

## Free plan limits
- Render free sleeps after 15 minutes without visitors. The running ESP32 keeps it awake. After the
  ESP32 has been off, the first opening takes about 1 minute.
- Render's free hours are 750 a month; 18 hours a day is about 560. Keep only this one free service running.
- Free services can restart at any time. Your data stays safe in Neon.
# JNV-Dharwad-online-attendance
