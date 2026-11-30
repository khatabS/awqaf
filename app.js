// ضع رابط Google Apps Script هنا (ينتهي بـ /exec)
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwiIszSxlx6JnpVZxf1xUga05jeL1ZYS7NA3I_G5amBDhlm-61Z5btXKOH2UMA-nDdA/exec";

const STORAGE_KEY = "deeds_sketches_records_v1";

const SAMPLE_RECORDS = [
  {
    id: "1",
    deed_number: "10245",
    sketch_number: "SK-4410",
    owner_name: "سالم بن حمد الهنائي",
    wilayat_area: "عبري - المرتفعات",
    area_usage: "600 م² - سكني",
    file_url: "",
    extracted_text: "رقم الملكية 10245 رقم الكروكي SK-4410 المالك سالم بن حمد الهنائي"
  },
  {
    id: "2",
    deed_number: "20891",
    sketch_number: "SK-9120",
    owner_name: "عمر بن سعيد الكلباني",
    wilayat_area: "عبري - الدريز",
    area_usage: "750 م² - سكني تجاري",
    file_url: "",
    extracted_text: "رقم الملكية 20891 رقم الكروكي SK-9120 المالك عمر بن سعيد الكلباني"
  }
];

let records = [];
let currentDataUrl = "";

// توحيد النصوص العربية لتحسين دقة البحث
function normalizeArabic(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

function showStatus(message, type = "success") {
  const banner = document.getElementById("status-banner");
  banner.textContent = message;
  banner.className = `status-banner ${type}`;
}

function hideStatus() {
  const banner = document.getElementById("status-banner");
  banner.className = "status-banner hidden";
}

function loadLocalRecords() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch {
      return [...SAMPLE_RECORDS];
    }
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(SAMPLE_RECORDS));
  return [...SAMPLE_RECORDS];
}

function saveLocalRecords(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

async function fetchAllRecords() {
  if (!APPS_SCRIPT_URL) {
    records = loadLocalRecords();
    renderResults();
    return;
  }

  try {
    const res = await fetch(`${APPS_SCRIPT_URL}?action=list`);
    const data = await res.json();
    records = Array.isArray(data.records) ? data.records : [];
    renderResults();
  } catch (err) {
    showStatus("تعذر جلب البيانات من السحابة، تم التحميل من التخزين المحلي.", "error");
    records = loadLocalRecords();
    renderResults();
  }
}

async function createRecord(record) {
  records.unshift(record);
  saveLocalRecords(records);

  if (!APPS_SCRIPT_URL) {
    return true;
  }

  try {
    await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", record })
    });
    return true;
  } catch (err) {
    showStatus("تم الحفظ محلياً، لكن تعذر إرسال النسخة السحابية حالياً.", "error");
    return true;
  }
}

function filterRecords() {
  const queryRaw = document.getElementById("search-input").value;
  const scope = document.getElementById("search-scope").value;
  const q = normalizeArabic(queryRaw);

  if (!q) return records;

  return records.filter((item) => {
    const deed = normalizeArabic(item.deed_number);
    const sketch = normalizeArabic(item.sketch_number);
    const owner = normalizeArabic(item.owner_name);
    const extra = normalizeArabic(`${item.wilayat_area || ""} ${item.area_usage || ""} ${item.extracted_text || ""}`);

    if (scope === "deed") return deed.includes(q);
    if (scope === "sketch") return sketch.includes(q);
    if (scope === "owner") return owner.includes(q);

    return deed.includes(q) || sketch.includes(q) || owner.includes(q) || extra.includes(q);
  });
}

function renderResults() {
  const listEl = document.getElementById("results-list");
  const countEl = document.getElementById("results-count");
  const matched = filterRecords();

  countEl.textContent = `عدد السجلات المطابقة: ${matched.length}`;

  if (matched.length === 0) {
    listEl.innerHTML = `<div class="card"><p class="hint">لا توجد نتائج مطابقة لبحثك الحالي.</p></div>`;
    return;
  }

  listEl.innerHTML = matched
    .map(
      (r) => `
      <article class="record-card">
        <h3>ملكية رقم: ${escapeHtml(r.deed_number)}</h3>
        <div class="record-row"><strong>رقم الكروكي:</strong> ${escapeHtml(r.sketch_number)}</div>
        <div class="record-row"><strong>اسم المالك:</strong> ${escapeHtml(r.owner_name)}</div>
        ${r.wilayat_area ? `<div class="record-row"><strong>الولاية / المنطقة:</strong> ${escapeHtml(r.wilayat_area)}</div>` : ""}
        ${r.area_usage ? `<div class="record-row"><strong>المساحة / الاستعمال:</strong> ${escapeHtml(r.area_usage)}</div>` : ""}
        ${
          r.file_url
            ? `<div class="record-row"><a href="${escapeAttr(r.file_url)}" target="_blank" rel="noopener">عرض الكروكي / الملف</a></div>`
            : r.preview_image
            ? `<div class="preview-box"><img src="${escapeAttr(r.preview_image)}" alt="صورة الكروكي" /></div>`
            : ""
        }
      </article>
    `
    )
    .join("");
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str = "") {
  return escapeHtml(str);
}

// أحداث التبويبات
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    hideStatus();
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));

    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
    if (btn.dataset.tab === "search-tab") {
      renderResults();
    }
  });
});

// أحداث البحث
document.getElementById("search-input").addEventListener("input", renderResults);
document.getElementById("search-scope").addEventListener("change", renderResults);
document.getElementById("clear-search-btn").addEventListener("click", () => {
  document.getElementById("search-input").value = "";
  renderResults();
});

// معاينة الصورة المرفوعة
document.getElementById("scan-file-input").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    document.getElementById("ocr-progress").textContent = "تم اختيار ملف؛ القراءة التلقائية المباشرة مفعّلة حالياً للصور (JPG/PNG).";
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    currentDataUrl = reader.result;
    const img = document.getElementById("scan-preview");
    img.src = currentDataUrl;
    document.getElementById("preview-box").classList.remove("hidden");
    document.getElementById("ocr-progress").textContent = "الصورة جاهزة للقراءة التلقائية.";
  };
  reader.readAsDataURL(file);
});

// تشغيل قراءة النص التلقائية الذكية وتعبئة الحقول
document.getElementById("run-ocr-btn").addEventListener("click", async () => {
  if (!currentDataUrl) {
    showStatus("اختر صورة للكروكي أو الملكية أولاً.", "error");
    return;
  }

  if (!APPS_SCRIPT_URL) {
    showStatus("يرجى ربط رابط APPS_SCRIPT_URL أولاً لتفعيل القراءة الذكية.", "error");
    return;
  }

  const progressEl = document.getElementById("ocr-progress");
  progressEl.textContent = "جاري تحليل الصورة واستخراج البيانات تلقائياً...";

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "ocr",
        image_data: currentDataUrl
      })
    });

    const data = await response.json();
    if (!data.ok || !data.fields) {
      throw new Error(data.error || "تعذر استخراج البيانات");
    }

    const f = data.fields;
    if (f.deed_number) document.getElementById("deed-number").value = f.deed_number;
    if (f.sketch_number) document.getElementById("sketch-number").value = f.sketch_number;
    if (f.owner_name) document.getElementById("owner-name").value = f.owner_name;
    if (f.wilayat_area) document.getElementById("wilayat-area").value = f.wilayat_area;
    if (f.area_usage) document.getElementById("area-usage").value = f.area_usage;
    if (f.extracted_text) document.getElementById("extracted-text").value = f.extracted_text;

    progressEl.textContent = "تم استخراج البيانات وتعبئة الحقول بنجاح!";
    showStatus("تمت قراءة الوثيقة وتعبئة الحقول تلقائياً، راجعها ثم اضغط حفظ السجل.");
  } catch (err) {
    progressEl.textContent = "تعذر إتمام القراءة التلقائية: " + err.message;
    showStatus("حدث خطأ أثناء تحليل الصورة.", "error");
  }
});

// حفظ سجل جديد
document.getElementById("record-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const newRecord = {
    id: String(Date.now()),
    deed_number: document.getElementById("deed-number").value.trim(),
    sketch_number: document.getElementById("sketch-number").value.trim(),
    owner_name: document.getElementById("owner-name").value.trim(),
    wilayat_area: document.getElementById("wilayat-area").value.trim(),
    area_usage: document.getElementById("area-usage").value.trim(),
    file_url: document.getElementById("file-url").value.trim(),
    preview_image: document.getElementById("file-url").value.trim() ? "" : currentDataUrl,
    extracted_text: document.getElementById("extracted-text").value.trim()
  };

  await createRecord(newRecord);
  e.target.reset();
  currentDataUrl = "";
  document.getElementById("preview-box").classList.add("hidden");
  document.getElementById("ocr-progress").textContent = "";
  showStatus("تم حفظ السجل بنجاح وأصبح متاحاً للبحث الفوري.");
});

fetchAllRecords();
