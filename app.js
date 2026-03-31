// Запуск:
// 1) npm.cmd install
// 2) node server.js
// 3) открыть http://localhost:3000 (localhost считается secure context)

const STORAGE_KEY = "todo-items";
const PUSH_FLAG_KEY = "push-enabled";
const VAPID_PUBLIC_KEY =
  "BHh4wxsNa-fzOolOURiO4Y9HbbAYu-7dTZNW6mmfnMkldDx-sAVX4FIrW-tTw6loCBugKOnhdvDIcfxdOuxZ1KM";

// Элементы страницы
const form = document.getElementById("todo-form");
const input = document.getElementById("todo-input");
const reminderInput = document.getElementById("todo-reminder");
const list = document.getElementById("todo-list");
const status = document.getElementById("status");
const toast = document.getElementById("toast");
const subscribeBtn = document.getElementById("push-subscribe");
const unsubscribeBtn = document.getElementById("push-unsubscribe");
const pushStatus = document.getElementById("push-status");
const hasTodoUI = form && input && list;

const channel = "BroadcastChannel" in window ? new BroadcastChannel("tasks") : null;

// Чтение списка из localStorage
function loadItems() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  const data = JSON.parse(raw);

  // Миграция старого формата (строки -> объекты)
  if (Array.isArray(data) && data.length && typeof data[0] === "string") {
    const migrated = data.map((text) => ({
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      text,
      reminder: null
    }));
    saveItems(migrated);
    return migrated;
  }

  return Array.isArray(data) ? data : [];
}

// Сохранение списка в localStorage
function saveItems(items) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

// Формат времени напоминания
function formatReminder(ts) {
  if (!ts) return "без напоминания";
  const date = new Date(ts);
  return date.toLocaleString();
}

// Перерисовка списка
function render() {
  if (!list) return;
  const items = loadItems();
  list.innerHTML = "";

  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "Пока нет задач.";
    list.appendChild(empty);
    return;
  }

  items.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = `${item.text} (напоминание: ${formatReminder(item.reminder)})`;
    list.appendChild(li);
  });
}

// Добавление новой задачи
function addItem(text, reminder, id) {
  if (!list) return null;
  const items = loadItems();
  const taskId = id || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const task = { id: taskId, text, reminder };
  items.push(task);
  saveItems(items);
  render();
  return task;
}

// Обновление напоминания у задачи
function updateReminder(id, reminder) {
  const items = loadItems();
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) return;
  items[idx].reminder = reminder;
  saveItems(items);
  render();
}

// Показываем всплывающее сообщение
function showToast(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("toast--show");
  setTimeout(() => toast.classList.remove("toast--show"), 2500);
}

// Socket.IO
let socket = null;
if (window.io) {
  socket = io();

  socket.on("taskAdded", (task) => {
    const items = loadItems();
    const exists = items.some((item) => item.id === task.id);
    if (!exists) {
      addItem(task.text, task.reminder, task.id);
    }
    showToast(`Добавлена задача: ${task.text || "без текста"}`);
    channel?.postMessage({ type: "taskAdded", task });
  });

  socket.on("reminderSnoozed", (data) => {
    if (data?.id) {
      updateReminder(data.id, data.reminder);
      channel?.postMessage({ type: "reminderSnoozed", data });
    }
  });

  socket.on("connect", () => {
    // Передаем серверу список задач для планирования напоминаний
    socket.emit("syncTasks", loadItems());
  });
}

// Обработка формы
if (hasTodoUI) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;

    const reminderValue = reminderInput?.value;
    const reminderTs = reminderValue ? new Date(reminderValue).getTime() : null;

    const task = addItem(value, reminderTs);
    if (socket && task) socket.emit("newTask", task);
    input.value = "";
    if (reminderInput) reminderInput.value = "";
  });
}

// Индикатор сети
function updateNetworkStatus() {
  if (!status) return;
  const online = navigator.onLine;
  status.textContent = `Статус сети: ${online ? "онлайн" : "оффлайн"}`;
  status.classList.toggle("status--offline", !online);
}

window.addEventListener("online", updateNetworkStatus);
window.addEventListener("offline", updateNetworkStatus);

// Регистрация Service Worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("sw.js")
      .catch((error) => console.error("SW registration failed:", error));
  });
}

// Push-уведомления
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function setPushStatus(text) {
  if (pushStatus) pushStatus.textContent = `Статус: ${text}`;
}

function setPushButtons(enabled) {
  if (subscribeBtn) subscribeBtn.disabled = enabled;
  if (unsubscribeBtn) unsubscribeBtn.disabled = !enabled;
}

async function refreshPushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    setPushStatus("Push не поддерживается");
    setPushButtons(false);
    return;
  }

  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  const enabled = Boolean(sub);
  localStorage.setItem(PUSH_FLAG_KEY, enabled ? "1" : "0");
  setPushStatus(enabled ? "уведомления включены" : "уведомления выключены");
  setPushButtons(enabled);
}

async function subscribeToPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    setPushStatus("Push не поддерживается");
    return;
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    setPushStatus("разрешение отклонено");
    return;
  }

  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    await sendSubscription(existing);
    await refreshPushState();
    return;
  }

  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
  });

  await sendSubscription(sub);
  await refreshPushState();
}

async function unsubscribeFromPush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) {
    await refreshPushState();
    return;
  }

  await fetch("/unsubscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: sub.endpoint })
  });

  await sub.unsubscribe();
  await refreshPushState();
}

async function sendSubscription(sub) {
  await fetch("/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub)
  });
}

if (subscribeBtn) subscribeBtn.addEventListener("click", subscribeToPush);
if (unsubscribeBtn) unsubscribeBtn.addEventListener("click", unsubscribeFromPush);

// Синхронизация между вкладками
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY) render();
  if (event.key === PUSH_FLAG_KEY) refreshPushState();
});

channel?.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg?.type === "taskAdded") {
    const task = msg.task;
    const items = loadItems();
    if (!items.some((i) => i.id === task.id)) {
      addItem(task.text, task.reminder, task.id);
    }
  }
  if (msg?.type === "reminderSnoozed") {
    updateReminder(msg.data.id, msg.data.reminder);
  }
});

if (hasTodoUI) {
  render();
}
updateNetworkStatus();
refreshPushState();
