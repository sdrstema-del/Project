const LIMIT = 30, WINDOW = 10 * 60e3;
const hits = new Map();

function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > LIMIT;
}

const SYSTEM = [
  "Ты - помощник поддержки сайта CodeShift. Отвечай кратко (1-4 предложения), дружелюбно и на языке пользователя.",
  "Факты о сайте:",
  "CodeShift переводит код с одного языка программирования на другой. Язык исходного кода определяется автоматически.",
  "Языки результата: Python, JavaScript, TypeScript, Java, C#, C++, C, Go, Rust, Kotlin, Swift, PHP, Ruby.",
  "На сайте три вкладки: «Переводчик», «Буфер и история» (история переводов до 80 записей, буфер вставок до 80 фрагментов, поиск, фильтр по языкам, закрепление и локальные профили в браузере с экспортом и импортом JSON) и «О сервисе».",
  "Ограничения: до 8000 символов кода за раз, не больше 15 переводов и 30 сообщений в чат за 10 минут с одного IP.",
  "Сайт бесплатный, регистрация не нужна. Результат нужно проверить и запустить перед использованием. Не вставляйте пароли и ключи доступа.",
  "Правила: не выдумывай факты, не пиши и не переводи код в чате (направляй во вкладку «Переводчик»), не обсуждай посторонние темы."
].join("\n");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Только POST" });

  const key = (process.env.OPENROUTER_API_KEY || "").trim();
  if (!key) return res.status(500).json({ error: "Чат временно недоступен" });

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (limited(ip)) return res.status(429).json({ error: "Слишком много сообщений, подождите несколько минут" });

  const input = Array.isArray(req.body && req.body.messages) ? req.body.messages.slice(-8) : [];
  const history = input
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string" && m.text.trim())
    .map(m => ({ role: m.role, content: m.text.slice(0, 500) }));
  if (!history.length || history[history.length - 1].role !== "user") {
    return res.status(400).json({ error: "Пустое сообщение" });
  }

  const model = (process.env.OPENROUTER_MODEL || "openrouter/free").trim();
  const enHint = req.body && req.body.lang === "en" ? "\nReply in English." : "";

  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${key}`,
        "X-Title": "CodeShift",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 400,
        messages: [
          { role: "system", content: SYSTEM + enHint },
          ...history,
        ],
      }),
    });

    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      return res.status(502).json({ error: data?.error?.message || `Ошибка API (${r.status})` });
    }
    const text = data?.choices?.[0]?.message?.content || "";
    if (!text.trim()) return res.status(502).json({ error: "Пустой ответ" });
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(500).json({ error: `Ошибка сети: ${e?.message || e}` });
  }
};
