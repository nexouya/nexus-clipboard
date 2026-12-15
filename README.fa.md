<a name="top"></a>
<div align="center" dir="rtl">
  <img src="src-tauri/icons/128x128.png" alt="" width="72" height="72">
  <h1>نکسوس کلیپ‌بورد</h1>
  <p>متن، لینک یا تصویری را که قبلاً کپی کرده‌اید پیدا کنید و مستقیماً در برنامه‌ای که با آن کار می‌کردید بچسبانید.</p>
  <p><a href="#start"><strong>دانلود برای ویندوز</strong></a> &nbsp;·&nbsp; <a href="https://github.com/nexouya/nexus-clipboard/releases/tag/v1.1.1">یادداشت انتشار ۱٫۱٫۱</a> &nbsp;·&nbsp; <a href="README.md">English</a></p>
  <p><a href="#themes"><kbd>شش تم</kbd></a> &nbsp; <a href="#search"><kbd>جست‌وجو</kbd></a> &nbsp; <a href="#shortcuts"><kbd>میانبرها</kbd></a> &nbsp; <a href="#privacy"><kbd>حریم خصوصی</kbd></a> &nbsp; <a href="#build"><kbd>ساخت برنامه</kbd></a></p>
  <a href="docs/screenshots/overview.webp"><img src="docs/screenshots/overview.webp" width="100%" alt="تاریخچهٔ نکسوس، جست‌وجو و پیش‌نمایش مورد انتخاب‌شده"></a>
  <br>
  <sub>این تصاویر از اجرای رابط نسخهٔ ۱٫۱٫۱ در Chromium، با دادهٔ نمونه و ارتباط شبیه‌سازی‌شدهٔ Tauri گرفته شده‌اند؛ از اجرای بومی ویندوز نیستند.</sub>
</div>

<div dir="rtl">

<a name="start"></a>

## ویندوز ۶۴ بیتی · نسخهٔ ۱٫۱٫۱

[**نصاب EXE**](https://github.com/nexouya/nexus-clipboard/releases/download/v1.1.1/Nexus.Clipboard_1.1.1_x64-setup.exe) · [**فایل ZIP بدون نصب**](https://github.com/nexouya/nexus-clipboard/releases/download/v1.1.1/Nexus.Clipboard_1.1.1_x64-no-install.zip) · [SHA-256](https://github.com/nexouya/nexus-clipboard/releases/download/v1.1.1/SHA256SUMS-Windows.txt) · [همهٔ نسخه‌ها](https://github.com/nexouya/nexus-clipboard/releases)

هر دو فایل **بدون امضای دیجیتال** هستند و اجرای برنامه به [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) نیاز دارد. نصاب برای همهٔ کاربران ویندوز نصب می‌شود و دسترسی مدیر سیستم می‌خواهد. اگر فایل ZIP را می‌گیرید، ابتدا آن را از حالت فشرده خارج کنید. هر دو نسخه از یک تاریخچه استفاده می‌کنند. پیش از اجرا، [فایل دانلودی را بررسی کنید](docs/windows-validation.md#build-a-candidate).

۱. نکسوس را باز کنید. در یک ویرایشگر متن، عبارت «یادداشت انتشار» و بعد متن دیگری را کپی کنید.

۲. با <kbd dir="ltr">Ctrl+Shift+V</kbd> پنجرهٔ انتخاب سریع را باز کنید، «انتشار» را بنویسید و <kbd>Enter</kbd> بزنید. در حالت پیش‌فرض، نکسوس متن اول را در همان ویرایشگر می‌چسباند.

۳. در پنجرهٔ اصلی، کنار منوی مرتب‌سازی، **History view** را باز کنید. **List** برای مرور تاریخچه، **Gallery** برای پیش‌نمایش بزرگ تصاویر و **Grid** برای نمایش سه کارت در هر ردیف است. اگر جا کم باشد، تعداد ستون‌ها کمتر می‌شود. نکسوس انتخابتان را به خاطر می‌سپارد.

<details>
<summary><strong>تصاویر انتخاب‌گر سریع و تنظیمات ظاهر</strong></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/quick-picker.webp"><img src="docs/screenshots/quick-picker.webp" width="100%" alt="جست‌وجو و فیلتر نوع محتوا در پنجرهٔ انتخاب سریع"><br><strong>انتخاب‌گر سریع</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/appearance.webp"><img src="docs/screenshots/appearance.webp" width="100%" alt="شش رنگ‌بندی و سه حالت روشن، تاریک و هماهنگ با سیستم"><br><strong>تنظیمات ظاهر</strong></a></td>
  </tr>
</table>

</details>

<a name="themes"></a>

## شش تم در دو حالت روشن و تاریک

از بخش <strong dir="ltr">Settings → Appearance</strong> رنگ‌بندی را انتخاب کنید. حالت روشن (Light)، تاریک (Dark) یا هماهنگ با سیستم (System) را جداگانه تنظیم کنید. هر تم را باز کنید تا همان گالری را در دو حالت ببینید. برای دیدن تصویر بزرگ‌تر، روی آن بزنید.

<details open>
<summary><strong>نعنایی · Mint</strong> &nbsp; <code dir="ltr">#10B981</code> &nbsp; پیش‌فرض</summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/mint-light.webp"><img src="docs/screenshots/mint-light.webp" width="100%" alt="نمای گالری با تم نعنایی در حالت روشن"><br><strong>روشن</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/mint-dark.webp"><img src="docs/screenshots/mint-dark.webp" width="100%" alt="نمای گالری با تم نعنایی در حالت تاریک"><br><strong>تاریک</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>بنفش · Iris</strong> &nbsp; <code dir="ltr">#6366F1</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/iris-light.webp"><img src="docs/screenshots/iris-light.webp" width="100%" alt="نمای گالری با تم بنفش در حالت روشن"><br><strong>روشن</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/iris-dark.webp"><img src="docs/screenshots/iris-dark.webp" width="100%" alt="نمای گالری با تم بنفش در حالت تاریک"><br><strong>تاریک</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>آبی فولادی · Steel</strong> &nbsp; <code dir="ltr">#3B82F6</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/steel-light.webp"><img src="docs/screenshots/steel-light.webp" width="100%" alt="نمای گالری با تم آبی فولادی در حالت روشن"><br><strong>روشن</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/steel-dark.webp"><img src="docs/screenshots/steel-dark.webp" width="100%" alt="نمای گالری با تم آبی فولادی در حالت تاریک"><br><strong>تاریک</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>صورتی · Rose</strong> &nbsp; <code dir="ltr">#F43F5E</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/rose-light.webp"><img src="docs/screenshots/rose-light.webp" width="100%" alt="نمای گالری با تم صورتی در حالت روشن"><br><strong>روشن</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/rose-dark.webp"><img src="docs/screenshots/rose-dark.webp" width="100%" alt="نمای گالری با تم صورتی در حالت تاریک"><br><strong>تاریک</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>مسی · Copper</strong> &nbsp; <code dir="ltr">#F59E0B</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/copper-light.webp"><img src="docs/screenshots/copper-light.webp" width="100%" alt="نمای گالری با تم مسی در حالت روشن"><br><strong>روشن</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/copper-dark.webp"><img src="docs/screenshots/copper-dark.webp" width="100%" alt="نمای گالری با تم مسی در حالت تاریک"><br><strong>تاریک</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>خاکستری · Graphite</strong> &nbsp; <code dir="ltr">#94A3B8</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/graphite-light.webp"><img src="docs/screenshots/graphite-light.webp" width="100%" alt="نمای گالری با تم خاکستری در حالت روشن"><br><strong>روشن</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/graphite-dark.webp"><img src="docs/screenshots/graphite-dark.webp" width="100%" alt="نمای گالری با تم خاکستری در حالت تاریک"><br><strong>تاریک</strong></a></td>
  </tr>
</table>

</details>

<a name="search"></a>

## جست‌وجو در تاریخچه

| نمونهٔ جست‌وجو | نتیجه |
| ---: | ---: |
| <code dir="ltr">"release notes" -draft</code> | عبارت «release notes» را پیدا می‌کند و نتیجه‌هایی را که واژهٔ «draft» دارند کنار می‌گذارد. |
| <code dir="ltr">C++</code> یا `✨` | خودِ نشانه‌ها و ایموجی را پیدا می‌کند. |
| `کیبورد` | شکل‌های مختلف حروف فارسی و عربی، از جمله `كيبورد` را هم پیدا می‌کند. |

نتایج را بر اساس نوع محتوا، برچسب یا مجموعه فیلتر کنید. در هر نتیجه، عبارت جست‌وجوشده را داخل متن می‌بینید. می‌توانید موارد مهم را سنجاق کنید، چند مورد را با هم دسته‌بندی کنید یا با ابزارهای محلی، JSON را مرتب کنید، حروف بزرگ و کوچک را تغییر دهید و سطرهای تکراری را حذف کنید.

<a name="shortcuts"></a>

## میانبرهای صفحه‌کلید

**در حالت پیش‌فرض، Enter در تاریخچه کپی می‌کند و در انتخاب‌گر سریع می‌چسباند.** برای تغییر میانبرهای سراسری به <strong dir="ltr">Settings → Shortcuts</strong> بروید.

| محل | کلید | عملکرد |
| ---: | ---: | ---: |
| سراسری | <code dir="ltr">Ctrl+Shift+V</code> | باز و بسته کردن انتخاب‌گر سریع |
| سراسری | <code dir="ltr">Ctrl+Shift+B</code> | چسباندن مورد قبلی، مگر اینکه محافظت شده باشد |
| سراسری | <code dir="ltr">Ctrl+Shift+P</code> | باز کردن فهرست فرمان‌ها |
| انتخاب‌گر سریع | `Tab` و <code dir="ltr">Shift+Tab</code> | جابه‌جایی بین فیلترهای نوع محتوا |
| انتخاب‌گر سریع | <code dir="ltr">Shift+Enter</code> | کپی متن بدون قالب‌بندی، به‌جای چسباندن |
| پنجرهٔ اصلی | <code dir="ltr">Ctrl+F</code> یا `/` | رفتن به کادر جست‌وجو |
| پنجرهٔ اصلی | <code dir="ltr">Ctrl+K</code> و <code dir="ltr">Ctrl+,</code> | باز کردن فهرست فرمان‌ها و تنظیمات، به‌ترتیب |
| تاریخچه | `↑` `↓` و `←` `→` | حرکت بین ردیف‌ها و حرکت بین کارت‌ها در گالری و شبکه |
| تاریخچه | `J` و `K` | انتخاب مورد بعدی و قبلی |
| تاریخچه | `P` و `Delete` | تغییر وضعیت سنجاق و انتقال به سطل زباله، به‌ترتیب |

<a name="privacy"></a>

## حریم خصوصی و ذخیره‌سازی

- **ثبت محتوا:** پیش از کپی اطلاعات محرمانه، ثبت را متوقف کنید. تشخیص خودکار ممکن است خطا کند. در بخش **Privacy & security** برنامه‌ها را استثنا کنید و در **History & storage** مدت نگهداری را تغییر دهید.
- **تاریخچهٔ محلی:** در ویندوز، داده‌ها در مسیر <code dir="ltr">%APPDATA%\dev.nexus.clipboard</code> ذخیره می‌شوند. تاریخچهٔ عادی **رمزگذاری نمی‌شود**. فایل‌های خروجی و نسخه‌های پشتیبان را خصوصی نگه دارید.
- **گاوصندوق:** در حالت پیش‌فرض، نکسوس متن‌هایی را که حساس تشخیص می‌دهد با <span dir="ltr">XChaCha20-Poly1305</span> رمزگذاری می‌کند. وقتی گاوصندوق قفل است، تنها مشخصات مورد حساس جدید ذخیره می‌شود، نه متن اصلی. برای ذخیرهٔ متن، قفل را باز کنید و متن اصلی را دوباره کپی کنید.
- **ابزارهای هوش مصنوعی:** به‌طور پیش‌فرض خاموش‌اند. اگر سرویسی را فعال کنید و یک دستور هوش مصنوعی اجرا کنید، متن و دستورتان به همان سرویس فرستاده می‌شود. ابزارهای عادی ویرایش متن روی دستگاه خودتان اجرا می‌شوند.

<a name="build"></a>

## ساخت از سورس

نکسوس با Rust،‏ Tauri 2،‏ SQLite FTS5،‏ React و TypeScript ساخته شده است. ابتدا Node.js 24،‏ pnpm 10، نسخهٔ پایدار Rust و [پیش‌نیازهای Tauri](https://v2.tauri.app/start/prerequisites/) را برای سیستم‌عامل خود نصب کنید. سپس در پوشهٔ اصلی پروژه این دستورها را اجرا کنید:

</div>

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test:frontend
pnpm app:dev
```

<div dir="rtl">

دستور `pnpm build` فقط رابط کاربری را می‌سازد. دستور `pnpm app:dev` برنامهٔ دسکتاپ را در حالت توسعه باز می‌کند.

- **ویندوز:** [ساخت نصاب و اعتبارسنجی آن](docs/windows-validation.md) · [گردش کار آزمون دستی](.github/workflows/windows-validation.yml)
- **لینوکس:** [مراحل ساخت DEB،‏ RPM و AppImage](.github/workflows/release.yml) · [فایل PKGBUILD آرچ](packaging/PKGBUILD). نسخهٔ ۱٫۱٫۱ بستهٔ آمادهٔ لینوکس ندارد.
- **آزمون:** [بررسی رابط کاربری، سنجش SQLite و آزمون اجرای برنامه](scripts/qa/README.md)

---

[مجوز AGPL-3.0-only](LICENSE) · [English](README.md) · [بازگشت به بالا](#top)

</div>
