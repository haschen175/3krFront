const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const webpush = require("web-push");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// VAPID-ключи (сгенерированы локально)
const VAPID_PUBLIC_KEY =
  "BHh4wxsNa-fzOolOURiO4Y9HbbAYu-7dTZNW6mmfnMkldDx-sAVX4FIrW-tTw6loCBugKOnhdvDIcfxdOuxZ1KM";
const VAPID_PRIVATE_KEY = "AmghNIe9oBv9U3TSouPIkpYo__pp5EIIndG-hqEo6TM";

webpush.setVapidDetails(
  "mailto:test@example.com",
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY
);

app.use(express.json());
app.use(express.static(path.join(__dirname)));

let subscriptions = [];
const reminders = new Map();
const timers = new Map();

app.get("/vapidPublicKey", (req, res) => {
  res.json({ key: VAPID_PUBLIC_KEY });
});

app.post("/subscribe", (req, res) => {
  const sub = req.body;
  if (!sub || !sub.endpoint) return res.status(400).json({ ok: false });

  const exists = subscriptions.some((item) => item.endpoint === sub.endpoint);
  if (!exists) subscriptions.push(sub);

  res.status(201).json({ ok: true });
});

app.post("/unsubscribe", (req, res) => {
  const sub = req.body;
  if (!sub || !sub.endpoint) return res.status(400).json({ ok: false });

  subscriptions = subscriptions.filter(
    (item) => item.endpoint !== sub.endpoint
  );
  res.json({ ok: true });
});

app.post("/snooze", (req, res) => {
  const { id, minutes } = req.body || {};
  if (!id) return res.status(400).json({ ok: false });

  const task = reminders.get(id);
  if (!task) return res.status(404).json({ ok: false });

  const delayMs = (Number(minutes) || 5) * 60 * 1000;
  task.reminder = Date.now() + delayMs;
  scheduleReminder(task);
  io.emit("reminderSnoozed", { id, reminder: task.reminder });
  res.json({ ok: true });
});

io.on("connection", (socket) => {
  socket.on("syncTasks", (tasks) => {
    if (!Array.isArray(tasks)) return;
    tasks.forEach((task) => {
      if (!task?.id) return;
      reminders.set(task.id, task);
      if (task.reminder) scheduleReminder(task);
    });
  });

  socket.on("newTask", (task) => {
    if (!task || !task.id) return;

    reminders.set(task.id, task);
    io.emit("taskAdded", task);

    if (task.reminder) {
      scheduleReminder(task);
    }
  });
});

function scheduleReminder(task) {
  const { id, text, reminder } = task;
  if (!reminder) return;

  if (timers.has(id)) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }

  const delay = reminder - Date.now();
  // Не шлем просроченные напоминания после перезагрузки
  if (delay <= 0) return;

  const timer = setTimeout(() => {
    sendPushToAll(text, id);
    timers.delete(id);
  }, delay);

  timers.set(id, timer);
}

function sendPushToAll(text, id) {
  const payload = JSON.stringify({
    title: "Напоминание",
    body: text || "Пора проверить задачу.",
    taskId: id
  });

  subscriptions.forEach((sub) => {
    webpush.sendNotification(sub, payload).catch((err) => {
      if (err.statusCode === 404 || err.statusCode === 410) {
        subscriptions = subscriptions.filter(
          (item) => item.endpoint !== sub.endpoint
        );
      }
    });
  });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});
