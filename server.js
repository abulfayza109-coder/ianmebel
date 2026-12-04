const express = require("express");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");

const PIN = process.env.ADMIN_PIN || "IAN987";
const SECRET = process.env.SECRET || "change-me-" + PIN;
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || "";
const IMGBB_API_KEY = process.env.IMGBB_API_KEY || "";

mongoose.connect(MONGO_URI)
  .then(() => console.log("MongoDB ulandi"))
  .catch(err => console.error("MongoDB xato:", err.message));

const itemSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  type: String,
  name: String,
  price: String,
  old: String,
  desc: String,
  photos: [String],
  ts: { type: Number, default: Date.now }
});

const reelSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  title: String,
  desc: String,
  videoUrl: String,
  videoData: String,
  ts: { type: Number, default: Date.now }
});

const eventSchema = new mongoose.Schema({
  item: String,
  kind: String,
  t: { type: Number, default: Date.now }
});

const Item = mongoose.model("Item", itemSchema);
const Reel = mongoose.model("Reel", reelSchema);
const Event = mongoose.model("Event", eventSchema);

const sign = e => crypto.createHmac("sha256", SECRET).update(String(e)).digest("hex");
const ok = t => {
  if (!t) return false;
  const [e, s] = t.split(".");
  return +e > Date.now() && s === sign(e);
};
const auth = (q, r, n) => {
  const m = (q.headers.cookie || "").match(/adm=([^;]+)/);
  ok(m && m[1]) ? n() : r.status(401).json({ error: "Kirish kerak" });
};

const tries = {};
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10e6, files: 15 },
  fileFilter: (q, f, cb) => cb(null, /^image\//.test(f.mimetype))
});

async function uploadToImgBB(file) {
  if (!IMGBB_API_KEY) throw new Error("IMGBB_API_KEY sozlanmagan");
  const form = new FormData();
  form.append("key", IMGBB_API_KEY);
  form.append("image", file.buffer.toString("base64"));

  const resp = await fetch("https://api.imgbb.com/1/upload", {
    method: "POST",
    body: form
  });
  const data = await resp.json();
  if (!resp.ok || !data.success || !data.data || !data.data.url) {
    throw new Error((data && data.error && data.error.message) || "ImgBB yuklashda xato");
  }
  return data.data.url;
}

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "25mb" }));

app.post("/api/login", (q, r) => {
  const ip = q.ip;
  const t = (tries[ip] = (tries[ip] || []).filter(x => x > Date.now() - 9e5));
  if (t.length >= 10) return r.status(429).json({ error: "Ko‘p urinish, keyinroq qayta urining" });
  if (String((q.body && q.body.pin) || "") !== PIN) {
    t.push(Date.now());
    return r.status(401).json({ error: "PIN noto‘g‘ri" });
  }
  const e = Date.now() + 7 * 864e5;
  r.setHeader(
    "Set-Cookie",
    "adm=" + e + "." + sign(e) + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800" + (q.secure ? "; Secure" : "")
  );
  r.json({ ok: 1 });
});

app.get("/api/me", (q, r) => {
  const m = (q.headers.cookie || "").match(/adm=([^;]+)/);
  r.json({ admin: ok(m && m[1]) });
});

app.post("/api/logout", (q, r) => {
  r.setHeader("Set-Cookie", "adm=; Path=/; Max-Age=0");
  r.json({ ok: 1 });
});

app.get("/api/items", async (q, r) => {
  try {
    const items = await Item.find({}, { _id: 0, __v: 0 }).sort({ ts: -1 }).lean();
    r.json(items);
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

const fields = b => ({
  type: String((b && b.type) || "").slice(0, 60),
  name: String((b && b.name) || "").slice(0, 120),
  price: String((b && b.price) || "").slice(0, 60),
  old: String((b && b.old) || "").slice(0, 60),
  desc: String((b && b.desc) || "").slice(0, 3000)
});

app.post("/api/items", auth, upload.array("photos", 15), async (q, r) => {
  try {
    const f = fields(q.body);
    const files = q.files || [];
    if (!f.name || !f.type || !files.length) {
      return r.status(400).json({ error: "Tur, nom va rasm kerak" });
    }
    const photos = await Promise.all(files.map(uploadToImgBB));
    const doc = await Item.create(
      Object.assign({ id: crypto.randomBytes(5).toString("hex"), photos, ts: Date.now() }, f)
    );
    r.json({
      id: doc.id,
      type: doc.type,
      name: doc.name,
      price: doc.price,
      old: doc.old,
      desc: doc.desc,
      photos: doc.photos,
      ts: doc.ts
    });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.put("/api/items/:id", auth, upload.array("photos", 15), async (q, r) => {
  try {
    const it = await Item.findOne({ id: q.params.id });
    if (!it) return r.status(404).json({ error: "Topilmadi" });
    let keep;
    try {
      keep = JSON.parse(q.body.keep);
    } catch (e) {
      keep = it.photos;
    }
    if (!Array.isArray(keep)) keep = it.photos;
    keep = keep.filter(p => it.photos.includes(p));
    const np = await Promise.all((q.files || []).map(uploadToImgBB));
    const finalPhotos = keep.concat(np);
    if (!finalPhotos.length) return r.status(400).json({ error: "Kamida 1 ta rasm kerak" });
    Object.assign(it, fields(q.body), { photos: finalPhotos });
    await it.save();
    r.json({
      id: it.id,
      type: it.type,
      name: it.name,
      price: it.price,
      old: it.old,
      desc: it.desc,
      photos: it.photos,
      ts: it.ts
    });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.delete("/api/items/:id", auth, async (q, r) => {
  try {
    const deleted = await Item.findOneAndDelete({ id: q.params.id });
    if (!deleted) return r.status(404).json({ error: "Topilmadi" });
    r.json({ ok: 1 });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

/* Reels (Topshirilgan obyektlar) */
app.get("/api/reels", async (q, r) => {
  try {
    const list = await Reel.find({}, { _id: 0, __v: 0 }).sort({ ts: -1 }).lean();
    r.json(list);
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.post("/api/reels", auth, async (q, r) => {
  try {
    const title = String((q.body && q.body.title) || "").trim().slice(0, 140);
    const desc = String((q.body && q.body.desc) || "").trim().slice(0, 1000);
    const videoUrl = String((q.body && q.body.videoUrl) || "").trim().slice(0, 1000);
    const videoData = String((q.body && q.body.videoData) || "");
    if (!title || (!videoUrl && !videoData)) {
      return r.status(400).json({ error: "Obyekt nomi va video havola yoki fayl kerak" });
    }
    if (videoData.length > 11e6) {
      return r.status(400).json({ error: "Video fayl juda katta (8 MB gacha yoki havola kiriting)" });
    }
    const doc = await Reel.create({
      id: "r_" + crypto.randomBytes(5).toString("hex"),
      title,
      desc,
      videoUrl,
      videoData,
      ts: Date.now()
    });
    r.json({
      id: doc.id,
      title: doc.title,
      desc: doc.desc,
      videoUrl: doc.videoUrl,
      videoData: doc.videoData,
      ts: doc.ts
    });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.delete("/api/reels/:id", auth, async (q, r) => {
  try {
    const deleted = await Reel.findOneAndDelete({ id: q.params.id });
    if (!deleted) return r.status(404).json({ error: "Topilmadi" });
    r.json({ ok: 1 });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.post("/api/event", async (q, r) => {
  try {
    const { item, kind } = q.body || {};
    if (!["visit", "order"].includes(kind)) return r.status(400).end();
    await Event.create({ item: String(item || "").slice(0, 20), kind, t: Date.now() });
    const count = await Event.countDocuments();
    if (count > 30000) {
      const oldest = await Event.find({}, { _id: 1 }).sort({ t: 1 }).limit(5000).lean();
      await Event.deleteMany({ _id: { $in: oldest.map(x => x._id) } });
    }
    r.json({ ok: 1 });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.get("/api/stats", auth, async (q, r) => {
  try {
    const events = await Event.find({}, { _id: 0, item: 1, kind: 1 }).lean();
    const by = {};
    events.filter(x => x.kind === "order").forEach(x => {
      by[x.item] = (by[x.item] || 0) + 1;
    });
    r.json({
      visits: events.filter(x => x.kind === "visit").length,
      orders: events.filter(x => x.kind === "order").length,
      by
    });
  } catch (e) {
    r.status(500).json({ error: e.message });
  }
});

app.use(express.static(path.join(__dirname, "public")));
app.use((e, q, r, n) => r.status(400).json({ error: e.message }));
app.listen(PORT, () => console.log("http://localhost:" + PORT));
