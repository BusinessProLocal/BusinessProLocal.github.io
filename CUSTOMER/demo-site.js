(function () {
  "use strict";
  const ADS_ENABLED = false;
  const config = window.SHOP_CONFIG, api = window.BusinessProDemo, forms = window.BusinessProForms;
  const app = document.getElementById("demo-app");
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const money = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const $ = id => document.getElementById(id);
  const bookingEnabled = config.demo.tier === "professional", storeEnabled = config.demo.tier === "business-pro";
  const pageName = document.body.dataset.page || "home";
  let ownerMenuCollapsed = false; // 11/23 (Tom): ☰ on computers folds the side tabs away
  let visitor, dashboardOpen = false, dashboardView = "dashboard", ownerMenuOpen = false, ownerMenuShown = false;
  let selectedOrderNumber = null, orderListOpen = false, timeListOpen = false, openBarberInBooking = () => {};
  let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let calendarTouched = false; // 11/30: ‹ › tapped — stop jumping ahead to the first month with an open day
  // 11/23 (Tom): the calendar is one strip of days side by side (Sat, Sun, Mon, Tue…) you drag through;
  // ownerCalendarAnchor = the day it started on — DAY VIEW jumps back to it.
  let ownerCalendarDate = null, ownerCalendarAnchor = null, employeeFilter = "all";
  const STRIP_DAYS = 14, STRIP_COLUMN = 210;
  let ownerCalendarObserver = null;
  let adLayoutRunning = false;
  let adLayoutReady = false;
  let adResizeTimer;
  const ownerStyles = document.createElement("link");
  ownerStyles.rel = "stylesheet";
  ownerStyles.href = "../../CUSTOMER/demo-owner.css?v=20261123k";
  document.head.appendChild(ownerStyles);
  // 11/19 (Tom): the owner view wears the real owner portal's new look (white and black, square corners)
  const ownerNewLook = document.createElement("script");
  ownerNewLook.src = "../../CUSTOMER/demo-new-look.js?v=20261120a";
  document.head.appendChild(ownerNewLook);
  const goldWords = document.createElement("script");
  goldWords.src = "../../CUSTOMER/gold-word.js?v=20261119a";
  document.head.appendChild(goldWords);
  // each barber's own color (blue, green): meaning colors stay in the new look, gold doesn't
  const employeeColor = id => id === config.barbers?.[0]?.id ? "#2463eb" : "#16a34a";
  const previewPhotos = {};
  const photoMessages = {};
  const ownerTabs = config.ownerTabs || [];
  const visitedLiveTabs = new Set();
  const expandedOwnerTabs = new Set();
  let previewPopupTimer, ownerMenuTimer;
  const plansLink = "../../index.html#start";
  function ownerTabLabel(tab) {
    const staff = config.barbers?.find(staff => staff.id === tab.staffId);
    return staff ? `${staff.name}'s ${tab.label}` : tab.label;
  }
  function openOwnerTab(id) {
    const tab = ownerTabs.flatMap(tab => [tab, ...(tab.children || [])]).find(tab => tab.id === id);
    if (!tab) throw new Error("Unknown demo owner tab.");
    if (tab.live) visitedLiveTabs.add(id);
    dashboardView = id;
    if (id === "appointments" && bookingEnabled) {
      const own = api.read(localStorage, config).bookings.filter(item => !item.example && !item.manual).at(-1);
      // 11/23 (Tom): the strip starts on the day being worked; DAY VIEW comes back to it
      ownerCalendarDate = new Date(own.date + "T12:00:00");
      ownerCalendarAnchor = new Date(ownerCalendarDate);
    }
    renderDashboard();
    document.querySelector("#daily-dashboard .content")?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function setOwnerMenuOpen(open) {
    ownerMenuOpen = open;
    const sidebar = document.querySelector("#daily-dashboard .sidebar");
    const toggle = $("owner-menu-toggle");
    sidebar?.classList.toggle("owner-menu-open", open);
    toggle?.setAttribute("aria-expanded", String(open));
  }
  function ownerNavigation() {
    const button = (tab, child = false) => `<button type="button" data-owner-tab="${escape(tab.id)}"
      ${tab.children ? `aria-expanded="${expandedOwnerTabs.has(tab.id)}" aria-controls="demo-submenu-${tab.id}"` : ""}
      class="${dashboardView === tab.id ? "active " : ""}${tab.live ? "owner-live-tab" : "owner-preview-tab"} ${tab.live && !visitedLiveTabs.has(tab.id) ? "owner-live-pulse" : ""} ${tab.live && tab.id !== "dashboard" && !visitedLiveTabs.has(tab.id) ? "owner-live-blink" : ""} ${child ? "owner-subtab" : ""}">
      <span>${escape(ownerTabLabel(tab))}</span><span class="owner-tab-tag${tab.live ? " is-live" : ""}">${tab.live ? "LIVE" : "Preview"}</span></button>`;
    return ownerTabs.map(tab => button(tab) + (tab.children ?
      `<div class="owner-demo-submenu" id="demo-submenu-${tab.id}" ${expandedOwnerTabs.has(tab.id) ? "" : "hidden"}>${tab.children.map(child => button(child, true)).join("")}</div>` : "")).join("");
  }
  const extraPhotos = config.photos.slice(1).filter(photo => photo.src !== config.photos[0].src);
  // 11/18 (Tom): the barbershop demo wears the Classic Grooming look (layout 6C) — same look as real barbershop sites
  const CLASSIC = bookingEnabled && String(config.siteStyle || "").toLowerCase() === "classic";
  const CLASSIC_ICONS = {
    cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    cut: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/></svg>',
    team: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>'
  };
  // 11/22 (Tom): barbershop service cards = name, a solid-black 2D picture, then the price (no description)
  const SERVICE_ICON_DIR = (() => {
    const tag = document.querySelector('script[src*="demo-site.js"]');
    try { return new URL("images/service-icons/", tag.src).href; } catch (error) { return "../../CUSTOMER/images/service-icons/"; }
  })();
  function serviceIcon(service) {
    if (service.icon) return String(service.icon).replace(/[^a-z0-9-]/gi, "");
    const name = String(service.name || "").toLowerCase();
    const beard = /beard|shape/.test(name);
    if (/kid|child|boy/.test(name)) return "kids-cut";
    if (/buzz/.test(name)) return beard ? "buzz-beard" : "buzz";
    if (/(cut|hair|fade)/.test(name) && beard) return "hair-beard";
    if (/fade/.test(name)) return "fade"; // 11/23 (Tom): skin fade = foil shaver
    if (/senior/.test(name)) return "senior-cut"; // 11/23 (Tom): senior cut = comb
    if (/line.?up|edge.?up/.test(name) && !beard) return "lineup"; // 11/23 (Tom): line-up = T-blade trimmer
    // 11/23 (Tom): a straight razor service gets the straight razor, not scissors
    if (/razor/.test(name) || (/shave/.test(name) && !beard)) return "razor";
    if (beard || /shave/.test(name)) return "beard";
    return "haircut";
  }
  function classicHeader() {
    const shop = config.shop;
    // the shop's name is the page's main heading: their logo (its alt words = the name for Google), or the name itself
    const badge = shop.logo ? `<img src="${escape(shop.logo)}" alt="${escape(shop.name)}">` : `<span>${escape(shop.name)}</span>`;
    return `<header class="shop-header classic-header">
      <nav aria-label="Main navigation" class="classic-nav"><span class="classic-nav-left"><button type="button" class="classic-menu-toggle" aria-expanded="false" aria-controls="classic-menu">&#9776; Menu</button><a href="index.html#home">Home</a><a href="index.html#barbers">Barbers</a><a href="index.html#services">Services</a></span>
      <h1 class="classic-name"><a class="classic-badge" href="index.html#home">${badge}</a></h1>
      <span class="classic-nav-right">${extraPhotos.length ? '<a href="index.html#photos">Photos</a>' : ""}<a href="index.html#contact">Contact</a><a class="classic-book" href="index.html#booking">Book Now</a></span></nav>
      <div class="classic-menu" id="classic-menu" hidden><a href="index.html#home">Home</a><a href="index.html#barbers">Barbers</a><a href="index.html#services">Services</a>${extraPhotos.length ? '<a href="index.html#photos">Photos</a>' : ""}<a href="index.html#contact">Contact</a></div></header>`;
  }
  // 11/22 (Tom): phones get Menu | logo | Book Now on one line; the other links drop down from Menu
  function setupClassicMenu() {
    const toggle = document.querySelector(".classic-menu-toggle"), menu = $("classic-menu");
    if (!toggle || !menu) return;
    toggle.addEventListener("click", () => {
      const open = menu.hidden;
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      // 11/23 (Tom): ☰ on computers too — the list drops down right under the ☰ button
      const header = toggle.closest(".classic-header");
      menu.style.left = window.innerWidth > 760 && header ? `${Math.round(toggle.getBoundingClientRect().left - header.getBoundingClientRect().left)}px` : "";
    });
    menu.addEventListener("click", event => {
      if (event.target.closest("a")) { menu.hidden = true; toggle.setAttribute("aria-expanded", "false"); }
    });
  }
  function classicHome() {
    const shop = config.shop, words = shop.classicHero || {};
    const hero = shop.heroImage || config.photos[0].src;
    const names = [], used = new Set();
    config.services.forEach(service => {
      const parts = String(service.name).toLowerCase().match(/[a-z0-9']+/g) || [];
      if (names.length < 3 && !parts.some(part => used.has(part))) { names.push(service.name); parts.forEach(part => used.add(part)); }
    });
    const tile = (icon, title, text, go, href) => `<a class="classic-tile" href="${href}"><span class="classic-tile-icon">${CLASSIC_ICONS[icon]}</span>
      <strong>${escape(title)}</strong><span class="classic-tile-text">${escape(text)}</span><span class="classic-tile-go">${escape(go)} &rarr;</span></a>`;
    const where = shop.addressLine2 ? `<h3>Haircuts in ${escape(shop.addressLine2)}</h3>` : "";
    return `<section id="home" class="classic-hero" style="background-image:linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.68)),url('${escape(hero)}')">
      <div class="hero-content">${shop.classicHero === false ? "" : `<p class="classic-script">${escape(words.script || "Classic")}</p><h2 class="classic-big">${escape(words.big || "Grooming")}</h2>
      <p class="classic-ribbon">${escape(words.ribbon || "Is Timeless")}</p>`}<a class="book-button classic-hero-book" href="#booking">Book Appointment</a></div></section>
      <section class="classic-tiles" aria-label="Quick links">
      ${tile("cal", "Appointments", "Pick your barber, day and time online. Takes under a minute.", "Book Now", "#booking")}
      ${tile("cut", "Our Services", `${names.join(", ")}${config.services.length > names.length ? " and more" : ""}.`, "See Prices", "#services")}
      ${tile("team", "Our Barbers", "Meet the crew behind the chair and see their work.", "Meet the Team", "#barbers")}</section>
      <section class="classic-about">${image(config.photos[0].src, config.photos[0].alt, "classic-about-photo")}
      <div class="classic-about-words"><h2>We protect the heritage of <span>classic barbering</span></h2>${where}
      <p>Hot towels, straight razors and a sharp fade, done the old-school way. Pull up a chair, relax, and leave looking your best.</p>
      <p class="classic-hours">${shop.hours.map(row => `<span><b>${escape(row.days)}</b> ${escape(row.hours)}</span>`).join("")}</p>
      <a class="book-button classic-about-book" href="#booking">Book Appointment</a></div></section>`;
  }
  // 11/19 (Tom): the gift shop demo wears the Model Gift Shop look (layout B: full photo storefront, white and black)
  const GIFT = storeEnabled && String(config.siteStyle || "").toLowerCase() === "gift";
  let giftFilter = "";
  const GIFT_ICONS = {
    lighthouse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21l1.2-12h3.6L15 21z"/><path d="M8.5 9h7M10 6h4v3h-4z"/><path d="M12 3v3M4 7l4 1M20 7l-4 1"/><path d="M5 21h14"/></svg>',
    bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14l-1.5 13h-11z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>'
  };
  function giftCollections() {
    const seen = [];
    config.products.forEach(product => {
      const name = String(product.category || "").trim();
      // 11/24 (TEST ALL): each collection gets its own picture (when there is one), not a product photo used twice
      if (name && !seen.some(item => item.name === name)) seen.push({ name, photo: (config.collectionPhotos || {})[name] || product.photo });
    });
    return seen.slice(0, 4);
  }
  function giftCartCount() {
    return api.read(localStorage, config).cart.reduce((sum, item) => sum + item.quantity, 0);
  }
  function giftHeader() {
    const shop = config.shop;
    const where = String(shop.addressLine2 || "").replace(/\s*,\s*/g, " · ").toUpperCase();
    const logo = shop.logo ? `<img src="${escape(shop.logo)}" alt="${escape(shop.name)}">` :
      `<span class="gift-logo-name">${GIFT_ICONS.lighthouse}${escape(shop.name)}</span>${where ? `<small>${escape(where)}</small>` : ""}`;
    const perksLine = shop.noteBar || "Free local pickup · We ship anywhere in the U.S.";
    return `<header class="shop-header gift-header"><p class="gift-note">${escape(perksLine)}</p>
      <nav aria-label="Main navigation" class="gift-nav">
      <span class="gift-nav-left"><button type="button" class="gift-menu-toggle" aria-expanded="false" aria-controls="gift-menu">&#9776; Menu</button>
      <a href="index.html#store">Shop</a>${giftCollections().length ? '<a href="index.html#collections">Collections</a>' : ""}</span>
      <h1 class="gift-logo"><a href="index.html#home">${logo}</a></h1>
      <span class="gift-nav-right"><a href="index.html#contact">Visit Us</a><a id="cart-link" class="gift-cart" href="cart.html">${GIFT_ICONS.bag}<span>Cart</span> <b>0</b></a></span></nav>
      <div class="gift-menu" id="gift-menu" hidden><a href="index.html#home">Home</a><a href="index.html#store">Shop</a>
      ${giftCollections().length ? '<a href="index.html#collections">Collections</a>' : ""}<a href="index.html#contact">Visit Us</a><a href="cart.html">Cart</a></div></header>`;
  }
  function setupGiftMenu() {
    const toggle = document.querySelector(".gift-menu-toggle"), menu = $("gift-menu");
    if (!toggle || !menu) return;
    toggle.addEventListener("click", () => {
      const open = menu.hidden;
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    });
    menu.addEventListener("click", event => {
      if (event.target.closest("a")) { menu.hidden = true; toggle.setAttribute("aria-expanded", "false"); }
    });
  }
  function giftHome() {
    const shop = config.shop;
    const hero = shop.heroImage || config.photos[0].src;
    const where = String(shop.addressLine2 || "").replace(/\s*,\s*/g, " · ");
    const collections = giftCollections();
    const perks = shop.perks || [["Shop Online", "Order any time, day or night"], ["Ships Anywhere", "Packed with care, tracked to your door"], ["Free Pickup", "Order online, grab it at the shop"]];
    return `<section id="home" class="gift-hero" style="background-image:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.55)),url('${escape(hero)}')">
      <div class="hero-content">${where ? `<p class="gift-kicker">${escape(where)}</p>` : ""}<h2>${escape(shop.heroTitle)}</h2>
      ${shop.heroSubtitle ? `<p class="gift-hero-text">${escape(shop.heroSubtitle)}</p>` : ""}
      <div class="gift-hero-buttons"><a class="book-button" href="#store">Shop Gifts</a><a class="book-button ghost" href="#contact">Visit Us</a></div></div></section>
      ${collections.length ? `<section id="collections" class="gift-collections"><h2>Shop by Collection</h2><p>${escape(shop.collectionsLine || "Find the right gift fast.")}</p>
      <div class="gift-collection-grid gift-count-${collections.length}">${collections.map(item => `<a class="gift-collection" href="#store" data-gift-collection="${escape(item.name)}">
      ${image(item.photo, item.name)}<span>${escape(item.name)}</span></a>`).join("")}</div></section>` : ""}
      <section class="gift-perks" aria-label="Why shop with us">${perks.map(([title, text]) => `<div><strong>${escape(title)}</strong><span>${escape(text)}</span></div>`).join("")}</section>`;
  }
  function giftStoreFilters() {
    const collections = giftCollections();
    if (collections.length < 2) return "";
    return `<div class="gift-filters" role="group" aria-label="Show a collection"><button type="button" data-gift-filter="" aria-pressed="${!giftFilter}">All</button>
      ${collections.map(item => `<button type="button" data-gift-filter="${escape(item.name)}" aria-pressed="${giftFilter === item.name}">${escape(item.name)}</button>`).join("")}</div>`;
  }
  function applyGiftFilter() {
    document.querySelectorAll("#store .product-card").forEach(card => {
      card.hidden = Boolean(giftFilter) && card.dataset.collection !== giftFilter;
    });
    document.querySelectorAll("[data-gift-filter]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.giftFilter === giftFilter)));
  }
  function setupGiftHome() {
    document.querySelectorAll("[data-gift-collection]").forEach(link => link.addEventListener("click", () => { giftFilter = link.dataset.giftCollection; applyGiftFilter(); }));
    document.querySelectorAll("[data-gift-filter]").forEach(button => button.addEventListener("click", () => { giftFilter = button.dataset.giftFilter; applyGiftFilter(); }));
    applyGiftFilter();
  }
  function giftVisit() {
    const shop = config.shop;
    const address = [shop.addressLine1, shop.addressLine2].filter(Boolean).join(", ");
    const map = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.name + ", " + address)}` : "";
    const photo = (config.photos[1] || config.photos[0]).src;
    return `<section id="contact" class="gift-visit"><div class="gift-visit-photo" style="background-image:url('${escape(photo)}')"></div>
      <div class="gift-visit-words"><h2>Visit the Shop</h2>${address ? `<p>${escape(shop.addressLine1 || "")}${shop.addressLine1 ? "<br>" : ""}${escape(shop.addressLine2 || "")}</p>` : ""}
      <div class="gift-hours">${shop.hours.map(row => `<span>${escape(row.days)}</span><span>${escape(row.hours)}</span>`).join("")}</div>
      <p class="gift-reach">${escape(shop.phoneDisplay || "")}${shop.phoneDisplay && shop.email ? " &middot; " : ""}${escape(shop.email || "")}</p>
      ${map ? `<a class="book-button" href="${escape(map)}" target="_blank" rel="noopener">Get Directions</a>` : ""}</div></section>`;
  }
  const status = message => { $("demo-status").textContent = message; };
  function error(failure) {
    $("demo-error").textContent = "Demo action failed: " + failure.message;
    console.error(failure);
  }
  function action(callback) {
    $("demo-error").textContent = "";
    try { callback(); } catch (failure) { error(failure); }
  }
  const image = (src, alt, className = "") => `<img class="${className}" src="${escape(src)}" alt="${escape(alt)}" loading="${className === "hero-photo" ? "eager" : "lazy"}">`;
  const ads = [
    { name: "Pine & Blade", phone: "207-555-0106", email: "book@pineandblade.com", domain: "pineandblade", holeSize: "small", type: "Barbershop", tagline: "Classic cuts & hot-towel shaves", button: "Book now",
      bg: "#13261c", accent: "#d9b25c", glow: "#2b5a40", photo: "../assets/ads/ad-pine-blade.jpg",
      icon: '<circle cx="14" cy="36" r="6"/><circle cx="34" cy="36" r="6"/><path d="M18 31 36 7M30 31 12 7"/>' },
    { name: "Harbor Light Salon", phone: "207-555-0107", email: "book@harborlightsalon.com", domain: "harborlightsalon", holeSize: "medium", type: "Hair salon", tagline: "Color, cuts & styling", button: "Book now",
      bg: "#14213d", accent: "#f2c57c", glow: "#2f4a80", photo: "../assets/ads/ad-harbor-light.jpg",
      icon: '<path d="M8 18h32v7H8z"/><path d="M11 25v12M15 25v12M19 25v12M23 25v12M27 25v12M31 25v12M35 25v12"/><path d="M38 6l1.5 3.5L43 11l-3.5 1.5L38 16l-1.5-3.5L33 11l3.5-1.5z" class="fill"/>' },
    { name: "Seaside Treasures", phone: "207-555-0108", email: "hello@seasidetreasures.com", domain: "seasidetreasures", holeSize: "medium", type: "Gifts & keepsakes", tagline: "Maine-made gifts, candles & sea glass", button: "Shop now",
      bg: "#0f3b3e", accent: "#f0d9a8", glow: "#1f6f73", photo: "../assets/ads/ad-seaside-treasures.jpg",
      icon: '<path d="M24 40 7 21C12 9 36 9 41 21Z"/><path d="M24 40 13 15M24 40 19 12M24 40V11M24 40 29 12M24 40 35 15"/><path d="M19 40h10"/>' },
    { name: "Northway Auto Care", phone: "207-555-0101", email: "service@northwayauto.com", domain: "northwayautocare", holeSize: "medium", type: "Auto shop", tagline: "Honest repairs, oil changes & inspections", button: "Call today",
      bg: "#1c1c1e", accent: "#e4572e", glow: "#3a2a24", photo: "../assets/ads/ad-northway-auto.jpg",
      icon: '<path d="M38.5 9.5a8 8 0 0 0-10.6 10L10 37.4a3 3 0 0 0 4.2 4.2L32 23.7a8 8 0 0 0 10-10.6l-5.2 5.2-4.6-1.1-1.1-4.6z"/>' },
    { name: "Iron Anchor Tattoo", phone: "207-555-0102", email: "ink@ironanchortattoo.com", domain: "ironanchortattoo", holeSize: "medium", type: "Tattoo & piercing", tagline: "Custom tattoos & piercing", button: "Book now",
      bg: "#0b0b0b", accent: "#c8102e", glow: "#3a0d14", photo: "../assets/ads/ad-iron-anchor.jpg",
      icon: '<circle cx="24" cy="9" r="4"/><path d="M24 13v28M15 20h18"/><path d="M8 29c1 7 8 12 16 12s15-5 16-12"/><path d="M5 32l3-4 4 3M43 32l-3-4-4 3"/>' },
    { name: "Evergreen Home Services", phone: "207-555-0103", email: "hello@evergreenhome.com", domain: "evergreenhomeservices", holeSize: "large", type: "Home services", tagline: "Cleaning, landscaping & snow plowing", button: "Get a quote",
      bg: "#16301f", accent: "#9fd18b", glow: "#2c5d3a", photo: "../assets/ads/ad-evergreen-home.jpg",
      icon: '<path d="M24 5 13 21h6L9 34h30L29 21h6z"/><path d="M24 34v8"/>' },
    { name: "Muddy Paws Pet Care", phone: "207-555-0104", email: "woof@muddypawspet.com", domain: "muddypawspetcare", holeSize: "medium", type: "Pet care", tagline: "Grooming, boarding & play", button: "Book now",
      bg: "#3b2414", accent: "#f4a259", glow: "#6b3f1f", photo: "../assets/ads/ad-muddy-paws.jpg",
      icon: '<ellipse class="fill" cx="24" cy="32" rx="9" ry="7.5"/><circle class="fill" cx="12.5" cy="21" r="3.8"/><circle class="fill" cx="19.5" cy="13.5" r="3.8"/><circle class="fill" cx="28.5" cy="13.5" r="3.8"/><circle class="fill" cx="35.5" cy="21" r="3.8"/>' },
    { name: "Sea Glass Nails & Spa", phone: "207-555-0105", email: "book@seaglassspa.com", domain: "seaglassnailsandspa", holeSize: "large", type: "Nails & spa", tagline: "Manicures, pedicures & massage", button: "Book now",
      bg: "#1d3b3a", accent: "#a8e6cf", glow: "#3f7f78", photo: "../assets/ads/ad-sea-glass.jpg",
      icon: '<path d="M24 40c-7-6-7-18 0-28 7 10 7 22 0 28z"/><path d="M24 40c-9 0-17-5-18-14 7-1 14 4 18 14zM24 40c9 0 17-5 18-14-7-1-14 4-18 14z"/>' }
  ];
  function adCard(ad, fullSize = false) {
    return `<span class="ad-bullethole ad-hole-${escape(ad.holeSize)}${fullSize ? " ad-card-full" : ""}">
      ${image(ad.photo, "", "ad-bullethole-photo")}
      ${image("../assets/ads/bullet-hole-frame.png", "", "ad-bullethole-frame")}
      <span class="ad-bullethole-copy">
        <strong class="ad-name">${escape(ad.name)}</strong>
        <span class="ad-phone">${escape(ad.phone)}</span>
        <span class="ad-email">${escape(ad.email)}</span></span></span>`;
  }
  function setDemoIndexing(ownerOnly) {
    const robots = document.head.querySelector('meta[name="robots"]');
    if (ownerOnly || pageName === "orders") {
      const meta = robots || document.createElement("meta");
      meta.name = "robots";
      meta.content = "noindex";
      if (!robots) document.head.appendChild(meta);
    } else if (robots) {
      robots.remove();
    }
  }
  function renderShell() {
    setDemoIndexing(false);
    app.classList.toggle("has-customer-ads", ADS_ENABLED && pageName === "home");
    app.classList.toggle("barber-customer-demo", bookingEnabled);
    app.classList.toggle("demo-classic", CLASSIC);
    document.body.classList.toggle("demo-classic-site", CLASSIC);
    app.classList.toggle("demo-gift", GIFT);
    document.body.classList.toggle("demo-gift-site", GIFT);
    document.title = config.shop.pageTitle;
    app.innerHTML = `${bookingEnabled ? '<div class="customer-demo-banner">Customer Demo<span class="customer-demo-more"> &mdash; this is what your customers see when they book an appointment with you.</span></div>' : ""}
      <div class="demo-ribbon">DEMO MODE &middot; ${storeEnabled ? "Business Pro" : "Business Pro " + escape(config.demo.label)}</div>
      ${CLASSIC || GIFT ? '<p class="demo-notice">Demo only. Saved on this device. No real texts, emails, payments or shipping; no shop server connections.</p>' + (GIFT ? giftHeader() : classicHeader()) : `<header class="shop-header"><h1>${escape(config.shop.name)}</h1><nav aria-label="Main navigation">
      <a href="index.html#home">Home</a><a href="index.html#${storeEnabled ? "store" : "services"}">${storeEnabled ? "Shop" : bookingEnabled ? "Services" : "Menu"}</a>
      ${extraPhotos.length && !storeEnabled ? '<a href="index.html#photos">Photos</a>' : ""}<a href="index.html#contact">Contact</a>
      ${bookingEnabled ? '<a href="index.html#booking">Book an appointment</a>' : ""}
      ${storeEnabled ? '<a id="cart-link" href="index.html#checkout">Cart</a>' : ""}</nav></header>`}
      ${CLASSIC || GIFT ? "" : '<p class="demo-notice">Demo only. Saved on this device. No real texts, emails, payments or shipping; no shop server connections.</p>'}
      <p id="demo-error" class="demo-error" role="alert"></p><p id="demo-status" role="status" aria-live="polite"></p>
      <main id="demo-content"></main>
      <!-- 11/23 (Tom): Design C — three next-step tiles, words only, a thin color line on top of each -->
      <nav class="demo-next-steps" aria-label="Next steps">
        <a class="demo-next demo-next-start" href="../../get-started/"><strong>Get started</strong><span>Pick your plan</span></a>
        <a class="demo-next demo-next-check" href="../../website-check/"><strong>Free website check</strong><span>See how yours scores</span></a>
        <a class="demo-next demo-next-home" href="../../index.html#"><strong>Business Pro home</strong><span>See every plan</span></a>
      </nav>
      <footer><span class="demo-footer-label">${escape(config.shop.name)} &middot; ${escape(config.demo.label)} demo${config.demo.label === "Business Pro" ? "" : " by Business Pro"}</span>
        <p class="bp-credit"><a href="https://businessprolocal.com/" target="_blank" rel="noopener">Website by Business Pro Local</a></p></footer>`;
    if (GIFT) setupGiftMenu(); setupClassicMenu();
    if (pageName === "home") renderAds();
  }
  function updateCartLink() {
    if (GIFT && $("cart-link")) { $("cart-link").querySelector("b").textContent = String(giftCartCount()); return; }
    if ($("cart-link")) $("cart-link").textContent = `Cart (${api.read(localStorage, config).cart.reduce((sum, item) => sum + item.quantity, 0)})`;
  }
  function renderAds() {
    if (!ADS_ENABLED) return;
    const excluded = bookingEnabled ? [0, 1, 2] : storeEnabled ? [2, 5] : [];
    const selected = ads.map((ad, index) => ({ ad, index })).filter(item => !excluded.includes(item.index));
    $("demo-content").insertAdjacentHTML("beforebegin", `<div class="ad-mobile-row" aria-label="Other local businesses">${selected.map(({ ad, index }) =>
        `<button type="button" class="ad-tab" data-ad="${index}" aria-label="${escape(ad.name)} sample ad, ${escape(ad.phone)}, ${escape(ad.email)}" aria-haspopup="dialog">${adCard(ad)}</button>`).join("")}</div>
      <dialog id="ad-popup" aria-label="Sample business ad"><div id="ad-popup-content"></div>
      <button type="button" id="close-ad">Close ad</button></dialog>`);
    document.querySelectorAll("[data-ad]").forEach(button => button.addEventListener("click", () => {
      $("ad-popup-content").innerHTML = `${adCard(ads[Number(button.dataset.ad)], true)}
        <p>Sample ad: this would open their website.</p>`;
      $("ad-popup").showModal();
    }));
    $("close-ad").addEventListener("click", () => $("ad-popup").close());
    $("ad-popup").addEventListener("click", event => { if (event.target === $("ad-popup")) $("ad-popup").close(); });
  }
  function emptyAdSpots(bounds, obstacles, minimumWidth = 100, aspectRatio = 0) {
    const levels = [...new Set([bounds.top, bounds.bottom, ...obstacles.flatMap(rect =>
      [Math.max(bounds.top, rect.top - 3), Math.min(bounds.bottom, rect.bottom + 3)])])]
      .filter(y => y >= bounds.top && y <= bounds.bottom).sort((a, b) => a - b);
    const spots = [];
    for (let start = 0; start < levels.length - 1; start++) {
      for (let end = start + 1; end < levels.length; end++) {
        const top = levels[start], bottom = levels[end];
        if (bottom - top < (aspectRatio ? minimumWidth / aspectRatio : 56)) continue;
        const blocked = obstacles.filter(rect => rect.top - 3 < bottom && rect.bottom + 3 > top)
          .map(rect => [Math.max(bounds.left, rect.left - 14), Math.min(bounds.right, rect.right + 14)])
          .filter(([left, right]) => right > left).sort((a, b) => a[0] - b[0]);
        let left = bounds.left;
        const gaps = [];
        for (const [begin, finish] of blocked) {
          if (begin > left) gaps.push([left, begin]);
          left = Math.max(left, finish);
        }
        if (left < bounds.right) gaps.push([left, bounds.right]);
        for (const [begin, finish] of gaps) {
          if (finish - begin < minimumWidth) continue;
          const width = aspectRatio ? Math.min(finish - begin, (bottom - top) * aspectRatio, 640) :
            Math.min(finish - begin, Math.min(bottom - top, 260) < 100 ? 300 : 260);
          if (width < minimumWidth) continue;
          const height = aspectRatio ? width / aspectRatio : Math.min(bottom - top, 260);
          spots.push({ left: begin + (finish - begin - width) / 2,
            top: top + (bottom - top - height) / 2, width, height });
        }
      }
    }
    return spots.sort((a, b) => b.width * b.height - a.width * a.height);
  }
  function adHoleSize(width) {
    return width < 160 ? "small" : width < 260 ? "medium" : "large";
  }
  function reserveAdSpacing(bounds, placements) {
    return placements.map(slot => ({
      left: bounds.left, right: bounds.right,
      top: slot.top - 40, bottom: slot.top + slot.height + 40
    }));
  }
  function layoutAds() {
    if (!ADS_ENABLED) return;
    const row = document.querySelector(".ad-mobile-row");
    if (adLayoutRunning || !row || document.body.classList.contains("demo-owner-open")) return;
    adLayoutRunning = true;
    try { layoutAdButtons(row); }
    finally { adLayoutRunning = false; }
  }
  function layoutAdButtons(row) {
    const buttons = [...app.querySelectorAll(".ad-mobile-row [data-ad]")]
      .sort((a, b) => Number(a.dataset.ad) - Number(b.dataset.ad));
    buttons.forEach(button => {
      button.removeAttribute("style");
    });
    const appBounds = app.getBoundingClientRect();
    const appStyles = getComputedStyle(app);
    const obstacles = [];
    app.querySelectorAll(".test-bar, .demo-ribbon, .shop-header, .demo-notice, .customer-demo-banner, .hero-photo, img:not(.ad-bullethole-photo):not(.ad-bullethole-frame):not(.gold-letter), .card, .demo-gallery, .demo-form, .demo-summary, .gold-word-piece, .menu-items span, .hero-content p > span, .contact-details p > span, .menu h3 > span, .contact-details h3 > span, .demo-footer-label, #booking > p, #store > p, button:not(.ad-tab), a:not(.ad-tab), input, select, textarea, video, canvas, iframe").forEach(el => {
      if (el.closest(".ad-mobile-row, #ad-popup")) return;
      const rect = el.getBoundingClientRect();
      if (rect.width && rect.height) obstacles.push(rect);
    });
    const bounds = { left: appBounds.left + 16, right: appBounds.right - 16,
      top: appBounds.top + 8, bottom: appBounds.bottom - 8 };
    const minimumWidth = window.innerWidth <= 760 ? 64 :
      Math.min(280, Math.max(96, (bounds.right - bounds.left) * .3));
    const placements = [];
    const sections = [...app.querySelectorAll("#demo-content > section")].map(element =>
      ({ element, id: element.id, rect: element.getBoundingClientRect() }));
    const footer = app.querySelector("footer");
    const footerBounds = footer.getBoundingClientRect();
    for (let index = 0; index < buttons.length; index++) {
      const blockers = [...obstacles, ...reserveAdSpacing(bounds, placements)];
      let spots = [];
      for (let candidateWidth = minimumWidth; candidateWidth >= 64 && !spots.length;
        candidateWidth = Math.floor(candidateWidth * .75)) {
        spots = emptyAdSpots(bounds, blockers, candidateWidth, 4 / 3);
      }
      if (!spots.length) {
        const width = Math.min(minimumWidth, bounds.right - bounds.left);
        const height = width * 3 / 4;
        placements.push({ left: bounds.left, top: bounds.bottom + 48 +
          placements.reduce((offset, item) => offset + item.height + 48, 0), width, height, label: "after customer content" });
        continue;
      }
      const targetY = bounds.top + (bounds.bottom - bounds.top) * (index + .5) / buttons.length;
      const slot = spots.reduce((best, candidate) =>
        Math.abs(candidate.top + candidate.height / 2 - targetY) <
          Math.abs(best.top + best.height / 2 - targetY) ? candidate : best);
      placements.push(slot);
      const section = sections.find(({ rect }) => {
        const centerY = slot.top + slot.height / 2;
        return centerY >= rect.top && centerY <= rect.bottom;
      });
      slot.label = section ? `${section.id || "customer content"} section` : "page gap";
      slot.anchor = section?.element || (slot.top >= footerBounds.top ? footer : app);
    }
    buttons.forEach((button, index) => {
      const slot = placements[index];
      const anchor = slot.anchor || footer;
      let layer = anchor === app ? row : anchor.querySelector(":scope > .ad-mobile-row");
      if (!layer) {
        layer = document.createElement("div");
        layer.className = "ad-mobile-row";
        layer.setAttribute("aria-label", "Other local businesses");
        anchor.appendChild(layer);
      }
      layer.appendChild(button);
      const anchorBounds = anchor.getBoundingClientRect();
      const anchorStyles = anchor === app ? appStyles : getComputedStyle(anchor);
      const tilt = [-2.5, 1.8, -1.2, 2.8, -.8, 2.2, -1.8, .9][index % 8];
      const angle = Math.abs(tilt) * Math.PI / 180;
      // Keep the rotated outline inside the reserved open rectangle.
      const scale = Math.min(slot.width / (slot.width * Math.cos(angle) + slot.height * Math.sin(angle)),
        slot.height / (slot.height * Math.cos(angle) + slot.width * Math.sin(angle)));
      const width = slot.width * scale, height = slot.height * scale;
      button.hidden = false;
      button.style.left = `${slot.left + (slot.width - width) / 2 - anchorBounds.left - parseFloat(anchorStyles.borderLeftWidth)}px`;
      button.style.top = `${slot.top + (slot.height - height) / 2 - anchorBounds.top - parseFloat(anchorStyles.borderTopWidth)}px`;
      button.style.width = `${width}px`;
      button.style.height = `${height}px`;
      button.style.setProperty("--ad-tilt", `${tilt}deg`);
      const hole = button.querySelector(".ad-bullethole");
      hole.classList.remove("ad-hole-small", "ad-hole-medium", "ad-hole-large");
      hole.classList.add(`ad-hole-${adHoleSize(width)}`);
      button.dataset.placement = slot.label;
    });
  }
  async function startAdLayout() {
    if (!ADS_ENABLED) return;
    try {
      await document.fonts.ready;
      requestAnimationFrame(() => {
        adLayoutReady = true;
        action(layoutAds);
      });
    } catch (failure) { error(failure); }
  }
  function resizeAds() {
    if (!ADS_ENABLED) return;
    clearTimeout(adResizeTimer);
    if (adLayoutReady) adResizeTimer = setTimeout(() => action(layoutAds), 200);
  }
  function renderHome() {
    document.body.classList.remove("demo-owner-open");
    app.classList.toggle("barber-customer-demo", bookingEnabled);
    const mobileAds = document.querySelector(".ad-mobile-row");
    if (mobileAds) mobileAds.remove();
    const shop = config.shop, state = api.read(localStorage, config);
    $("demo-content").innerHTML = `${CLASSIC ? classicHome() : GIFT ? giftHome() : `<section id="home">${image(config.photos[0].src, config.photos[0].alt, "hero-photo")}
      <div class="hero-content"><h2>${escape(shop.heroTitle)}</h2><p><span>${escape(shop.heroSubtitle)}</span></p>
      ${!bookingEnabled && !storeEnabled ? '<button id="call-order" type="button">Call to order</button><p id="call-message" role="status"></p>' :
        `<a class="book-button" href="#${storeEnabled ? "store" : "booking"}">${storeEnabled ? "Shop coastal gifts" : "Customer Demo"}</a>`}</div></section>`}
      ${config.menu ? `<section id="services"><h2>Our Menu</h2><div class="menu">${config.menu.map(group =>
        `<article><h3><span>${escape(group.name)}</span></h3><ul class="menu-items">${group.items.map(item =>
          `<li>${image(item.photo, item.text.split("$")[0].trim(), "menu-thumbnail")}<span>${escape(item.text)}</span></li>`).join("")}</ul></article>`).join("")}</div></section>` : ""}
      ${bookingEnabled ? `<section id="services"><h2>Our Services</h2><div class="card-grid">${config.services.map(service =>
        CLASSIC ? `<article class="card classic-service" ${bookService(service)}><h3>${escape(service.name)}</h3><img class="classic-service-icon" src="${SERVICE_ICON_DIR}${serviceIcon(service)}.png?v=20261123b" alt="${escape(service.name)} tool picture" loading="lazy" onerror="this.onerror=null;this.src='${SERVICE_ICON_DIR}haircut.png'"><p class="classic-service-price">${money(service.price * 100)}</p></article>`
          : `<article class="card" ${bookService(service)}><h3>${escape(service.name)}</h3><p>${escape(service.description)}</p><p>${money(service.price * 100)}</p></article>`).join("")}</div></section>` : ""}
      ${extraPhotos.length && !storeEnabled ? `<section id="photos"><h2>A Look Around</h2><div class="demo-gallery">
      ${extraPhotos.map(photo => image(photo.src, photo.alt)).join("")}</div></section>` : ""}
      ${bookingEnabled ? `<section id="barbers"><h2>${config.barbers.length === 1 ? "Meet the Barber" : "Meet the Barbers"}</h2><div class="card-grid">${config.barbers.map((staff, index) =>
        `<article class="card barber-card" data-barber-card="${escape(staff.id)}"><h3>${escape(staff.name)}</h3><p>${escape(staff.cardSpecialty)}</p><p>${escape(staff.bio)}</p>
        ${barberPhotoControl(staff, index, state)}
        <button type="button" class="book-with-barber" data-book-with="${escape(staff.id)}">Book with ${escape(staff.name.split(" ")[0])}</button></article>`).join("")}</div></section>
      <section id="booking"><h2>Try Booking Your Customer's Appointment</h2><p>This is exactly how your customers will book an appointment.</p>
      ${bookingForm()}</section>` : ""}
      ${storeEnabled ? `<section id="store"><h2>${escape(GIFT ? shop.storeTitle || "Shop Our Gifts" : "Shop Coastal Favorites")}</h2><p>Ship to your address or choose free local pickup.</p>
      ${GIFT ? giftStoreFilters() : ""}<div class="card-grid">${config.products.map(product => {
        const count = api.stock(config, state, product.id);
        if (GIFT) return `<article class="card product-card gift-card" data-collection="${escape(product.category || "")}"><div class="gift-photo">${image(product.photo, product.name)}
          ${count === 0 ? '<span class="gift-tag gift-tag-out">Sold out</span>' : count <= 3 ? `<span class="gift-tag">Only ${count} left</span>` : ""}</div>
          <h3>${escape(product.name)}</h3><p class="gift-price">${money(product.priceCents)}</p><p class="product-description">${escape(product.description)}</p>
          <div class="add-row"><label>Quantity<select data-qty="${escape(product.id)}" autocomplete="off" aria-label="${escape(product.name)} quantity" ${count === 0 ? "disabled" : ""}>
          ${Array.from({ length: count + 1 }, (_, quantity) =>
            `<option value="${quantity}" ${quantity === (state.cart.find(item => item.id === product.id)?.quantity || 0) ? "selected" : ""}>${quantity}</option>`).join("")}
          </select></label></div>
          <p class="added-message" data-added="${escape(product.id)}" role="status"></p></article>`;
        return `<article class="card product-card">${image(product.photo, product.name)}<h3>${escape(product.name)}</h3>
          <p>${money(product.priceCents)}</p><p class="product-description">${escape(product.description)}</p>
          <p>${count === 0 ? "Out of stock" : count <= 3 ? `Only ${count} left` : "In stock"}</p>
          <div class="add-row"><label>Quantity<select data-qty="${escape(product.id)}" autocomplete="off" aria-label="${escape(product.name)} quantity">
          ${Array.from({ length: count + 1 }, (_, quantity) =>
            `<option value="${quantity}" ${quantity === (state.cart.find(item => item.id === product.id)?.quantity || 0) ? "selected" : ""}>${quantity}</option>`).join("")}
          </select></label></div>
          <p class="added-message" data-added="${escape(product.id)}" role="status"></p></article>`;
      }).join("")}</div></section>` : ""}
      ${storeEnabled ? `<section id="checkout"><h2>Your Order</h2>${checkoutContent(state)}</section>` : ""}
      ${GIFT ? giftVisit() : `<section id="contact"><h2>Hours &amp; Contact</h2><div class="contact-details"><p><span>${[shop.phoneLink ? `<a href="tel:${escape(shop.phoneLink)}">${escape(shop.phoneDisplay)}</a>` : escape(shop.phoneDisplay || ""), escape(shop.email || "")].filter(Boolean).join(" &middot; ")}</span></p>
      <p class="address"><span>${escape([shop.addressLine1, shop.addressLine2].filter(Boolean).join(", "))}</span></p><h3><span>Hours</span></h3>
      ${shop.hours.map(row => `<p><span><strong>${escape(row.days)}</strong>: ${escape(row.hours)}</span></p>`).join("")}</div></section>`}`;
    if (mobileAds) $("demo-content").insertAdjacentElement("beforebegin", mobileAds);
    if ($("call-order")) $("call-order").addEventListener("click", () => { $("call-message").textContent = `Call ${shop.phoneDisplay} to order`; });
    if (bookingEnabled) {
      setupBooking();
      config.barbers.forEach((staff, index) => photoInput(`barber-photo-${staff.id}`, index === 0 ? "barberPhoto" : `barberPhoto:${staff.id}`));
    }
    if (storeEnabled) setupCheckout();
    if (GIFT) setupGiftHome();
    document.querySelectorAll("[data-qty]").forEach(select => select.addEventListener("change", () => {
      const id = select.dataset.qty;
      const message = document.querySelector(`[data-added="${id}"]`);
      message.textContent = "";
      try {
        const quantity = Number(select.value);
        if (!Number.isInteger(quantity) || quantity < 0) throw new Error("Choose a whole-number quantity.");
        const state = api.setQuantity(localStorage, config, id, quantity);
        select.dataset.savedQuantity = String(quantity);
        updateOrderTotals(state);
        updateCartLink();
      } catch (failure) {
        select.value = select.dataset.savedQuantity || String(state.cart.find(item => item.id === id)?.quantity || 0);
        message.textContent = failure.message;
        console.error(failure);
      }
    }));
  }
  function contactFields(prefix) {
    return `<label>Your name<input id="${prefix}-name" required maxlength="80" autocomplete="name"></label>
      <label>Phone<input id="${prefix}-phone" type="tel" required autocomplete="tel"></label>
      <label>Email<input id="${prefix}-email" type="email" required maxlength="254" autocomplete="email"></label>`;
  }
  function enhanceContact(form, prefix) {
    const fields = { name: `${prefix}-name`, phone: `${prefix}-phone`, email: `${prefix}-email` };
    const values = () => ({ ...forms.leadValues(sessionStorage), name: "Jake Miller", email: "jake.test@example.com" });
    forms.enhance(form);
    forms.addDemoButton($("booking-info"), fields, values);
  }
  // 11/22 (Tom): tap a service card → straight to booking with that service picked
  const bookService = service => `data-book-service="${escape(service.id)}" role="button" tabindex="0" aria-label="Book ${escape(service.name)}" title="Tap to book ${escape(service.name)}"`;
  // 11/22 (Tom): each service in the booking picker gets its own color so they stand out
  const SERVICE_COLORS = ["#12355b", "#1f6fd1", "#15803d", "#6d28d9", "#b45309", "#0f766e", "#be123c", "#334155"];
  function bookingForm() {
    return `<form id="booking-form" class="demo-form">
      <div class="booking-hidden-fields" hidden><select id="demo-service" required><option value="">Select a service</option>
      ${config.services.map(service => `<option value="${escape(service.id)}">${escape(service.name)}</option>`).join("")}</select>
      <select id="demo-staff" required><option value="">Select a barber</option>
      ${config.barbers.map(staff => `<option value="${escape(staff.id)}">${escape(staff.name)}</option>`).join("")}</select>
      <select id="demo-time" required disabled><option value="">Choose a day first</option></select></div>
      <fieldset id="booking-step-barber"><legend>1. Pick your barber</legend>
      <p id="booking-pick-first" class="booking-date-note booking-need-service" role="alert" hidden></p>
      <div class="booking-barber-list">${config.barbers.map(staff => `<div class="booking-barber" data-barber-row="${escape(staff.id)}">
        <button type="button" class="booking-barber-button" data-pick-barber="${escape(staff.id)}" aria-expanded="false" aria-controls="barber-services-${escape(staff.id)}">
        <span class="booking-barber-name">${escape(staff.name)}</span><span class="booking-barber-specialty">${escape(staff.cardSpecialty || "")}</span><span class="booking-caret" aria-hidden="true">&#9662;</span></button>
        <div class="booking-service-list" id="barber-services-${escape(staff.id)}" hidden>${config.services.filter(service => staff.serviceIds.includes(service.id)).map((service, index) =>
          `<button type="button" class="booking-service-option" style="--svc-color:${SERVICE_COLORS[index % SERVICE_COLORS.length]}" data-pick-service="${escape(service.id)}" data-service-barber="${escape(staff.id)}">
          <span>${escape(service.name)}</span><span>${money(service.price * 100)}</span></button>`).join("")}</div></div>`).join("")}</div>
      <p id="booking-with" class="booking-choice" hidden></p></fieldset>
      <fieldset><legend>2. Pick a day &amp; time</legend><input id="demo-date" type="hidden">
      <div class="booking-date-calendar" data-swipe-prev="#calendar-prev" data-swipe-next="#calendar-next" aria-label="Available appointment dates">
      <div class="booking-date-calendar-toolbar"><button id="calendar-prev" type="button" aria-label="Previous month">&lt;</button>
      <strong id="calendar-month"></strong><button id="calendar-next" type="button" aria-label="Next month">&gt;</button></div>
      <div class="booking-date-weekdays" aria-hidden="true">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => `<span>${day}</span>`).join("")}</div>
      <div id="calendar-days" class="booking-date-grid"></div><p class="booking-date-note" id="booking-date-note">Pick your barber first, then tap a day to see open times.</p></div>
      <p id="booking-time-choice" class="booking-choice" hidden></p></fieldset>
      <fieldset id="booking-info" disabled><legend>3. Your information</legend>${contactFields("demo")}</fieldset>
      <div id="booking-summary" class="demo-summary" aria-live="polite"></div>
      <p>No payment or text consent is needed in demo mode. Nothing is sent.</p>
      <p id="booking-error" class="checkout-error" role="alert"></p>
      <button type="submit" id="demo-confirm" disabled>Confirm appointment</button></form>`;
  }
  function renderCalendar() {
    const days = api.dates(), state = api.read(localStorage, config);
    const first = new Date(days[0] + "T00:00:00"), last = new Date(days.at(-1) + "T00:00:00");
    // 11/30 (Tom / TEST ALL): on the last days of a month (Nov 30, a closed Monday) the calendar opened on a month with
    // no open days left. Until the visitor taps ‹ › or picks a day, jump ahead to the first month with an open day.
    if (!calendarTouched && !$("demo-date").value) {
      const pick0 = !$("demo-service").value || !$("demo-staff").value;
      const openDay = key => pick0 ? config.barbers.some(staff => staff.serviceIds.length && api.slots(config, state, staff.id, staff.serviceIds[0], key).length)
        : api.slots(config, state, $("demo-staff").value, $("demo-service").value, key).length > 0;
      const monthKey = m => `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
      const lastMonth = new Date(last.getFullYear(), last.getMonth(), 1);
      while (calendarMonth < lastMonth && !days.some(k => k.startsWith(monthKey(calendarMonth)) && openDay(k))) calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
    }
    $("calendar-month").textContent = calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    $("calendar-prev").disabled = calendarMonth <= new Date(first.getFullYear(), first.getMonth(), 1);
    $("calendar-next").disabled = calendarMonth >= new Date(last.getFullYear(), last.getMonth(), 1);
    const offset = (calendarMonth.getDay() + 6) % 7;
    let html = "<span></span>".repeat(offset);
    const count = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate();
    // 11/22 (Tom): before a service is picked the open days still show (not all gray);
    // tapping one then asks for the service first.
    const picking = !$("demo-service").value || !$("demo-staff").value;
    const previewSlots = key => config.barbers.some(staff => staff.serviceIds.length &&
      api.slots(config, state, staff.id, staff.serviceIds[0], key).length) ? ["open"] : [];
    for (let day = 1; day <= count; day++) {
      const key = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const available = picking ? previewSlots(key) : api.slots(config, state, $("demo-staff").value, $("demo-service").value, key);
      // 11/23 (Tom): color — open days green, picked day blue, today gold ring, off/full light red, past days faded
      const look = available.length ? "is-open" : days.includes(key) ? "is-off" : "is-past";
      const now = new Date(), todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      html += `<button type="button" class="booking-date-day ${look}${key === todayKey ? " is-today" : ""} ${$("demo-date").value === key ? "is-selected" : ""}" data-day="${key}"
        aria-pressed="${$("demo-date").value === key}" aria-label="${key}${available.length ? " available" : " unavailable"}" ${available.length ? "" : "disabled"}>
        ${day}${!available.length && days.includes(key) ? "<small>OFF/<wbr>FULL</small>" : ""}</button>`;
    }
    $("calendar-days").innerHTML = html;
    const picked = $("demo-date").value && document.querySelector(`[data-day="${$("demo-date").value}"]`);
    if (picked && timeListOpen) {
      const cells = Array.from($("calendar-days").children);
      const rowEnd = Math.min(cells.length - 1, Math.floor(cells.indexOf(picked) / 7) * 7 + 6);
      const available = api.slots(config, state, $("demo-staff").value, $("demo-service").value, $("demo-date").value);
      const label = new Date($("demo-date").value + "T00:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
      cells[rowEnd].insertAdjacentHTML("afterend", `<div class="booking-time-dropdown" role="listbox" aria-label="Open times on ${escape(label)}">
        <p class="booking-time-heading">Open times · ${escape(label)}</p>
        ${available.length ? available.map(time => `<button type="button" class="booking-time-option${$("demo-time").value === time ? " selected" : ""}" data-pick-time="${time}">${api.timeLabel(time)}</button>`).join("") :
          "<p>No open times this day.</p>"}</div>`);
    }
    document.querySelectorAll("[data-day]").forEach(button => button.addEventListener("click", () => action(() => {
      if (!$("demo-service").value || !$("demo-staff").value) {
        $("booking-date-note").textContent = `First tap a service above (${config.services.slice(0, 2).map(item => item.name).join(", ")}…), then pick your day.`;
        $("booking-date-note").classList.add("booking-need-service");
        $("booking-pick-first").textContent = "Pick your barber and a service first ↓ then choose your day.";
        $("booking-pick-first").hidden = false;
        openBarberInBooking($("demo-staff").value || config.barbers[0].id);
        return;
      }
      const same = $("demo-date").value === button.dataset.day;
      $("demo-date").value = button.dataset.day;
      timeListOpen = same ? !timeListOpen : true;
      refreshTimes(); renderCalendar();
    })));
    document.querySelectorAll("[data-pick-time]").forEach(button => button.addEventListener("click", () => action(() => {
      $("demo-time").value = button.dataset.pickTime;
      timeListOpen = false;
      refreshSummary(); renderCalendar();
      $("booking-info").scrollIntoView({ block: "start", behavior: "smooth" });
    })));
  }
  function refreshTimes() {
    const available = api.slots(config, api.read(localStorage, config), $("demo-staff").value, $("demo-service").value, $("demo-date").value);
    const keep = $("demo-time").value;
    $("demo-time").innerHTML = '<option value="">Select a time</option>' + available.map(time => `<option value="${time}">${api.timeLabel(time)}</option>`).join("");
    if (available.includes(keep)) $("demo-time").value = keep;
    $("demo-time").disabled = !available.length;
    refreshSummary();
  }
  function refreshSummary() {
    const service = config.services.find(item => item.id === $("demo-service").value);
    const staff = config.barbers.find(item => item.id === $("demo-staff").value);
    const ready = Boolean(service && staff && $("demo-date").value && $("demo-time").value);
    const timeChoice = $("booking-time-choice");
    if (timeChoice) {
      timeChoice.hidden = !($("demo-date").value && $("demo-time").value);
      if (!timeChoice.hidden) timeChoice.innerHTML = `<strong>${escape(new Date($("demo-date").value + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }))} · ${escape(api.timeLabel($("demo-time").value))}</strong> <button type="button" class="booking-change" data-change-time>Change</button>`;
      timeChoice.querySelector("[data-change-time]")?.addEventListener("click", () => { timeListOpen = true; renderCalendar(); });
    }
    $("booking-info").disabled = !ready;
    $("demo-confirm").disabled = !ready;
    $("booking-summary").textContent = ready ?
      `${service.name} with ${staff.name} on ${new Date($("demo-date").value + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} at ${api.timeLabel($("demo-time").value)}. ${money(service.price * 100)}; nothing charged in this demo. ` +
      [$("demo-name").value, $("demo-phone").value, $("demo-email").value].filter(Boolean).join(" · ") : "";
  }
  // 11/23 (Tom): New Booking Texts — the owner (and the booked barber) get a text on every online booking.
  // Same message the real server sends (lib/bookingAlerts.js). Settings live on Business Info.
  const BOOKING_ALERTS_KEY = `bpDemoBookingAlerts:${config.shop.name}`;
  function readBookingAlerts() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(BOOKING_ALERTS_KEY) || "{}") || {}; } catch { saved = {}; }
    return { owner: { phone: "", on: true, ...(saved.owner || {}) }, staff: { ...(saved.staff || {}) } };
  }
  function alertDigits(value) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
    return digits;
  }
  function alertPhone(value) {
    const d = alertDigits(value);
    return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : String(value || "").trim(); // 11/24 (Tom): dashes
  }
  function bookingAlertMessage(booking, shop) {
    const service = config.services.find(item => item.id === booking.serviceId);
    const staff = config.barbers.find(item => item.id === booking.staffId);
    const day = new Date(booking.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" });
    return `${shop}: New booking${booking.number ? ` #${booking.number}` : ""}. ${String(booking.name || "").trim()} ${alertPhone(booking.phone)}. ` +
      `${service?.name || "Appointment"}, ${day} ${api.timeLabel(booking.time)}${staff ? ` with ${staff.name}` : ""}.`;
  }
  // One click listener for the whole page (capture, so the owner panel's own click handling can't swallow it).
  document.addEventListener("click", event => {
    if (event.target?.closest?.("#demo-alert-save")) saveBookingAlerts();
  }, true);
  // Who got it: "you" (owner turned on) and the booked barber (turned on). An owner who cuts is just "you".
  function bookingAlertWho(booking) {
    const alerts = readBookingAlerts();
    const who = [];
    if (alerts.owner.on) who.push("you");
    const staff = config.barbers.find(item => item.id === booking.staffId);
    if (staff && staff.id !== "owner" && alerts.staff[staff.id]?.on) who.push(staff.name);
    return who;
  }
  function showTextPreview(booking) {
    const service = config.services.find(item => item.id === booking.serviceId);
    const staff = config.barbers.find(item => item.id === booking.staffId);
    const when = new Date(booking.date + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    const first = String(booking.name || "").trim().split(/\s+/)[0] || "there";
    const shop = visitor?.business || config.shop.name;
    let dialog = $("text-preview");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "text-preview";
      dialog.className = "text-preview";
      dialog.setAttribute("aria-labelledby", "text-preview-title");
      document.body.appendChild(dialog);
    }
    dialog.innerHTML = `<p class="text-preview-tag">SHOP OWNER VIEW</p>
      <h2 id="text-preview-title">Your customer just got this text</h2>
      <p class="text-preview-intro">The second they book, Business Pro texts them automatically. Here's exactly what ${escape(first)} would see:</p>
      <div class="text-preview-phone" aria-label="Sample text message">
        <p class="text-preview-from">${escape(shop)}</p>
        <div class="text-preview-bubble">
          <p>Hi ${escape(first)}! You're booked at ${escape(shop)}.${booking.number ? ` Ticket #${escape(booking.number)}.` : ""}</p>
          <p><strong>${escape(service?.name || "Appointment")}</strong> with ${escape(staff?.name || "your barber")}<br>${escape(when)} at ${escape(api.timeLabel(booking.time))}</p>
          <p>Need to cancel or reschedule? Tap here:<br><span class="text-preview-link">businessprolocal.com/manage/…</span></p>
          <p>Reply STOP to opt out.</p>
        </div>
        <p class="text-preview-time">Delivered · just now</p>
      </div>
      ${(() => {
        const who = bookingAlertWho(booking);
        if (!who.length) return `<p class="text-preview-intro">Want a text every time someone books? Turn on New Booking Texts in Business Info.</p>`;
        return `<p class="text-preview-intro" id="text-preview-owner-intro">At the same time, ${escape(who.join(" and "))} got this one:</p>
      <div class="text-preview-phone text-preview-owner" aria-label="New booking text to the shop">
        <p class="text-preview-from">Business Pro</p>
        <div class="text-preview-bubble"><p>${escape(bookingAlertMessage(booking, shop))}</p></div>
        <p class="text-preview-time">Delivered · just now</p>
      </div>`;
      })()}
      <p class="text-preview-note">Demo only. No text was actually sent. If they cancel or reschedule, they get a text for that too, and you get notified.</p>
      <button type="button" id="text-preview-go" class="text-preview-go">Go to my dashboard</button>`;
    $("text-preview-go").addEventListener("click", () => { dialog.close(); jumpToDashboard(); });
    dialog.addEventListener("cancel", event => { event.preventDefault(); dialog.close(); jumpToDashboard(); }, { once: true });
    dialog.showModal();
    $("text-preview-go").focus();
  }
  function setupBooking() {
    enhanceContact($("booking-form"), "demo");
    ["demo-name", "demo-phone", "demo-email"].forEach(id => {
      $(id).addEventListener("input", refreshSummary);
      $(id).addEventListener("change", refreshSummary);
    });
    const pickBarberService = (staffId, serviceId) => {
      const staff = config.barbers.find(item => item.id === staffId);
      const service = config.services.find(item => item.id === serviceId);
      $("demo-staff").value = staffId;
      $("demo-service").value = serviceId;
      $("demo-date").value = ""; $("demo-time").value = ""; timeListOpen = false;
      document.querySelectorAll(".booking-service-list").forEach(list => { list.hidden = true; });
      document.querySelectorAll("[data-pick-barber]").forEach(button => {
        button.setAttribute("aria-expanded", "false");
        button.closest(".booking-barber").classList.toggle("is-picked", button.dataset.pickBarber === staffId);
      });
      document.querySelector(".booking-barber-list").hidden = true;
      $("booking-with").hidden = false;
      $("booking-with").innerHTML = `<strong>${escape(staff.name)} · ${escape(service.name)} · ${money(service.price * 100)}</strong> <button type="button" class="booking-change" data-change-barber>Change</button>`;
      $("booking-with").querySelector("[data-change-barber]").addEventListener("click", () => {
        document.querySelector(".booking-barber-list").hidden = false; $("booking-with").hidden = true;
      });
      $("booking-date-note").textContent = "Tap a day to see open times. Green days are open; red days are off or full.";
      $("booking-date-note").classList.remove("booking-need-service");
      $("booking-pick-first").hidden = true;
      renderCalendar(); refreshTimes();
    };
    openBarberInBooking = staffId => {
      document.querySelector(".booking-barber-list").hidden = false; $("booking-with").hidden = true;
      document.querySelectorAll("[data-pick-barber]").forEach(button => {
        const open = button.dataset.pickBarber === staffId;
        button.setAttribute("aria-expanded", String(open));
        $("barber-services-" + button.dataset.pickBarber).hidden = !open;
      });
      $("booking-step-barber").scrollIntoView({ block: "start", behavior: "smooth" });
    };
    document.querySelectorAll("[data-pick-barber]").forEach(button => button.addEventListener("click", () => {
      const list = $("barber-services-" + button.dataset.pickBarber), open = list.hidden;
      document.querySelectorAll(".booking-service-list").forEach(other => { other.hidden = true; });
      document.querySelectorAll("[data-pick-barber]").forEach(other => other.setAttribute("aria-expanded", "false"));
      list.hidden = !open; button.setAttribute("aria-expanded", String(open));
    }));
    document.querySelectorAll("[data-pick-service]").forEach(button => button.addEventListener("click", () => action(() =>
      pickBarberService(button.dataset.serviceBarber, button.dataset.pickService))));
    document.querySelectorAll("[data-book-with]").forEach(button => button.addEventListener("click", () => openBarberInBooking(button.dataset.bookWith)));
    const bookThisService = serviceId => action(() => {
      const offering = config.barbers.filter(staff => staff.serviceIds.includes(serviceId));
      if (!offering.length) return;
      if (offering.length === 1) {
        // one barber does it: pick both, the customer goes right to the calendar
        pickBarberService(offering[0].id, serviceId);
        (document.querySelector(".booking-date-calendar") || $("booking")).scrollIntoView({ block: "center", behavior: "smooth" });
        return;
      }
      // several barbers do it: open the barber list with that service marked under each one
      document.querySelectorAll(".booking-service-option").forEach(option => option.classList.toggle("is-suggested", option.dataset.pickService === serviceId));
      openBarberInBooking(offering[0].id);
      $("booking-pick-first").textContent = `Pick your barber for ${config.services.find(item => item.id === serviceId)?.name || "this service"} ↓`;
      $("booking-pick-first").hidden = false;
    });
    document.querySelectorAll("[data-book-service]").forEach(card => {
      card.addEventListener("click", () => bookThisService(card.dataset.bookService));
      card.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); bookThisService(card.dataset.bookService); } });
    });
    document.querySelectorAll("[data-barber-card] .barber-photo-frame").forEach(frame => frame.addEventListener("click", event => {
      if (event.target.closest(".photo-remove, .photo-button, input")) return;
      const photo = frame.querySelector(".photo-preview");
      if (!photo || photo.hidden || !photo.getAttribute("src")) {
        frame.closest(".photo-control")?.querySelector('input[type="file"]')?.click();
        return;
      }
      openBarberInBooking(frame.closest("[data-barber-card]").dataset.barberCard);
    }));
    [["calendar-prev", -1], ["calendar-next", 1]].forEach(([id, delta]) => $(id).addEventListener("click", () => action(() => {
      calendarTouched = true;
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + delta, 1);
      renderCalendar();
    })));
    $("demo-time").addEventListener("change", refreshSummary);
    $("booking-form").addEventListener("submit", event => {
      event.preventDefault();
      formAction("booking-error", () => {
        const booked = api.book(localStorage, config, { serviceId: $("demo-service").value, staffId: $("demo-staff").value,
          date: $("demo-date").value, time: $("demo-time").value, name: $("demo-name").value,
          phone: $("demo-phone").value, email: $("demo-email").value });
        showTextPreview(booked);
      });
    });
    renderCalendar();
  }
  function formAction(errorId, callback) {
    $(errorId).textContent = "";
    try { callback(); }
    catch (failure) {
      if ($(errorId)) { $(errorId).textContent = failure.message; console.error(failure); }
      else error(failure);
    }
  }
  // 11/25 (Tom): the phone's Back button steps back inside the demo (owner view -> customer site), never out of it
  window.addEventListener("popstate", event => {
    if (!dashboardOpen || event.state?.demo === "owner") return;
    if (pageName !== "home") { location.href = "index.html"; return; }
    action(() => {
      dashboardOpen = false;
      document.body.classList.remove("demo-owner-open");
      renderShell(); renderHome(); updateCartLink();
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
  });
  function jumpToDashboard(orderId) {
    try { if (!dashboardOpen && history.state?.demo !== "owner") history.pushState({ demo: "owner" }, "", location.href); } catch (e) {}
    dashboardOpen = true;
    dashboardView = "dashboard";
    renderDashboard();
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }
  function renderCart() {
    const state = api.read(localStorage, config);
    $("demo-content").innerHTML = `<section><h2>Your Cart</h2>${state.cart.length ? state.cart.map(item => {
      const product = config.products.find(product => product.id === item.id);
      return `<article class="cart-row">${image(product.photo, product.name)}<div><h3>${escape(product.name)}</h3><p>${money(product.priceCents)} each</p></div>
        <label>Quantity<input type="number" min="1" max="${api.stock(config, state, item.id)}" step="1" value="${item.quantity}" data-quantity="${escape(item.id)}"></label>
        <button type="button" data-remove="${escape(item.id)}">Remove</button></article>`;
    }).join("") : "<p>Your cart is empty.</p>"}${state.cart.length ? `<div class="demo-summary order-totals"><p><span>Subtotal</span><span>${money(api.total(config, state))}</span></p>
      <p><span>Maine sales tax (5.5%)</span><span>${money(api.taxCents(config, state))}</span></p>
      <p><span>Shipping</span><span>Choose at checkout</span></p><p class="grand-total"><span>Total</span><span>${money(api.grandTotal(config, state))}</span></p></div>` : ""}
      <div class="cart-actions"><a class="book-button ghost" href="index.html#store">Continue shopping</a>${state.cart.length ? '<a class="book-button" href="checkout.html">Checkout</a>' : ""}</div></section>`;
    document.querySelectorAll("[data-quantity]").forEach(input => input.addEventListener("change", () => action(() => {
      if (!input.checkValidity()) throw new Error("Choose a whole-number quantity within available stock.");
      api.setQuantity(localStorage, config, input.dataset.quantity, Number(input.value)); renderCart(); updateCartLink();
    })));
    document.querySelectorAll("[data-remove]").forEach(button => button.addEventListener("click", () => action(() => {
      api.setQuantity(localStorage, config, button.dataset.remove, 0); renderCart(); updateCartLink();
    })));
  }
  function renderCheckout() {
    const state = api.read(localStorage, config);
    $("demo-content").innerHTML = `<section id="checkout"><h2>Your Order</h2>${checkoutContent(state)}
      <div class="cart-actions"><a class="book-button ghost" href="index.html#checkout">Back to shop &amp; order</a></div></section>`;
    setupCheckout();
  }
  function orderTotals(state) {
    if (!state.cart.length) return "<p>No items yet. Pick a quantity above.</p>";
    const pickup = $("checkout-shipping")?.value === "Pickup";
    return state.cart.map(item => {
      const product = config.products.find(product => product.id === item.id);
      return `<p class="order-line"><span>${escape(product.name)} &times; ${item.quantity}</span><span>${money(product.priceCents * item.quantity)}</span></p>`;
    }).join("") + `<p class="subtotal"><span>Subtotal</span><span>${money(api.total(config, state))}</span></p>
      <p><span>Maine sales tax (5.5%)</span><span>${money(api.taxCents(config, state))}</span></p>
      <p><span>Shipping</span><span>${pickup ? "Free pickup" : "$0.00 (demo)"}</span></p>
      <p class="grand-total"><span>Total</span><span>${money(api.grandTotal(config, state))}</span></p>`;
  }
  function checkoutContent(state) {
    return `<div id="order-totals" class="demo-summary order-totals" aria-live="polite">${orderTotals(state)}</div>
      <form id="checkout-form" class="demo-form"><label>Name<input id="checkout-name" required maxlength="80" autocomplete="name"></label>
      <label>Ship or Pickup<select id="checkout-shipping"><option>Ship</option><option>Pickup</option></select></label>
      <fieldset id="checkout-address"><legend>Shipping address</legend>
      <label>Street address<input id="checkout-street" required maxlength="200" autocomplete="shipping address-line1"></label>
      <label>City<input id="checkout-city" required maxlength="100" autocomplete="shipping address-level2"></label>
      <label>State (2-letter)<input id="checkout-state" required maxlength="2" pattern="[A-Za-z]{2}" autocomplete="shipping address-level1"></label>
      <label>ZIP<input id="checkout-zip" required maxlength="5" pattern="[0-9]{5}" inputmode="numeric" autocomplete="shipping postal-code"></label></fieldset>
      <p id="checkout-error" class="checkout-error" role="alert"></p>
      <button id="place-order" type="submit" ${state.cart.length ? "" : "disabled"}>Place order (demo, no charge)</button></form>`;
  }
  function updateOrderTotals(state) {
    $("order-totals").innerHTML = orderTotals(state);
    $("place-order").disabled = !state.cart.length;
  }
  function setupCheckout() {
    const fields = { name: "checkout-name", street: "checkout-street", city: "checkout-city", state: "checkout-state", zip: "checkout-zip" };
    const values = () => {
      const saved = forms.leadValues(sessionStorage);
      return { name: saved.name, ...(api.parseAddress(saved.address) || api.parseAddress(forms.sample.address)) };
    };
    forms.addDemoButton($("checkout-form"), fields, values);
    $("checkout-state").addEventListener("input", event => { event.target.value = event.target.value.toUpperCase(); });
    $("checkout-shipping").addEventListener("change", () => {
      const pickup = $("checkout-shipping").value === "Pickup";
      $("checkout-address").hidden = pickup;
      $("checkout-address").disabled = pickup;
      try { updateOrderTotals(api.read(localStorage, config)); }
      catch (failure) { $("checkout-error").textContent = failure.message; console.error(failure); }
    });
    $("checkout-form").addEventListener("submit", event => {
      event.preventDefault();
      formAction("checkout-error", () => {
        const order = api.checkout(localStorage, config, { name: $("checkout-name").value, shippingMethod: $("checkout-shipping").value,
          shippingAddress: { street: $("checkout-street").value, city: $("checkout-city").value,
            state: $("checkout-state").value, zip: $("checkout-zip").value } });
        updateCartLink();
        jumpToDashboard(order.id);
      });
    });
  }
  function staffPhotoSrc(field, state) {
    // 11/22: a demo can set a starting barber photo (barbers[].photo); removing it hides it for this visit
    if (field in previewPhotos) return previewPhotos[field];
    const staff = field === "barberPhoto" ? config.barbers?.[0] : config.barbers?.find(item => field === `barberPhoto:${item.id}`);
    return state[field] || staff?.photo || "";
  }
  function photoControl(id, field, label, alt, state) {
    const src = staffPhotoSrc(field, state);
    const barber = field.startsWith("barberPhoto");
    return `<div class="photo-control"><button type="button" class="photo-button" data-photo-input="${id}">${label}</button>
      <input type="file" id="${id}" class="sr-only" accept="image/*" aria-label="${label}">
      ${barber ? '<div class="barber-photo-frame">' : ""}
      <img id="${id}-preview" class="photo-preview" alt="${alt}" ${src ? `src="${escape(src)}"` : "hidden"}>
      ${barber ? `<button type="button" class="photo-remove" data-remove-photo="${escape(field)}" aria-label="Remove ${escape(alt)}" ${src ? "" : "hidden"}>&times;</button>` : ""}
      ${barber ? `<div id="${id}-placeholder" class="barber-photo-placeholder"${src ? " hidden" : ""}><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="20" r="12"/><path d="M10 58v-6a22 22 0 0 1 44 0v6z"/></svg><span>Put your picture here</span></div></div>` : ""}
      <p id="${id}-message" class="photo-message" role="status">${escape(photoMessages[field] || "")}</p></div>`;
  }
  function barberPhotoControl(staff, index, state) {
    return photoControl(`barber-photo-${staff.id}`, index === 0 ? "barberPhoto" : `barberPhoto:${staff.id}`,
      "Add your barber photo", `${staff.name} barber photo`, state);
  }
  function shrinkPhoto(src) {
    return new Promise((resolve, reject) => {
      const photo = new Image();
      photo.onerror = () => reject(new Error("This image format could not be opened. Try a JPG or PNG photo."));
      photo.onload = () => {
        try {
          const scale = Math.min(1, 800 / Math.max(photo.naturalWidth, photo.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("This browser could not prepare a photo preview.");
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(photo, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL("image/jpeg", .8);
          if (!compressed.startsWith("data:image/jpeg;base64,")) throw new Error("This photo could not be resized.");
          resolve(compressed);
        } catch (failure) { reject(failure); }
      };
      photo.src = src;
    });
  }
  function photoInput(id, field) {
    const input = $(id), preview = $(id + "-preview"), message = $(id + "-message");
    const remove = document.querySelector(`[data-remove-photo="${field}"]`);
    document.querySelector(`[data-photo-input="${id}"]`).addEventListener("click", () => input.click());
    remove?.addEventListener("click", () => action(() => {
      api.removePhoto(localStorage, config, field);
      selection++;
      previewPhotos[field] = "";
      preview.removeAttribute("src");
      preview.hidden = true;
      if ($(id + "-placeholder")) $(id + "-placeholder").hidden = false;
      remove.hidden = true;
      input.value = "";
      photoMessages[field] = "Photo removed from this device.";
      message.textContent = photoMessages[field];
    }));
    let selection = 0;
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      const current = ++selection;
      if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
        error(new Error("Choose a photo from your camera or photo library, not an SVG drawing.")); return;
      }
      $("demo-error").textContent = "";
      const src = URL.createObjectURL(file);
      preview.src = src;
      preview.hidden = false;
      if (remove) remove.hidden = false;
      if ($(id + "-placeholder")) $(id + "-placeholder").hidden = true;
      message.textContent = "Photo selected. Shrinking it for this device...";
      try {
        const compressed = await shrinkPhoto(src);
        if (current !== selection) return;
        previewPhotos[field] = compressed;
        preview.src = compressed;
        try {
          api.savePhoto(localStorage, config, field, compressed);
          photoMessages[field] = "Photo saved on this device. Nothing uploaded.";
          message.textContent = photoMessages[field];
        } catch (failure) {
          photoMessages[field] = "Your photo is shown, but could not be saved. It will not survive a reload. Free browser storage and choose the photo again.";
          message.textContent = photoMessages[field];
          error(new Error("Photo preview could not be saved on this device: " + failure.message));
        }
      } catch (failure) {
        if (current === selection) {
          preview.removeAttribute("src");
          preview.hidden = true;
          if (remove) remove.hidden = true;
          if ($(id + "-placeholder")) $(id + "-placeholder").hidden = false;
          message.textContent = "The photo could not be prepared. Try a JPG or PNG.";
          error(failure);
        }
      } finally {
        URL.revokeObjectURL(src);
        if (current === selection) input.value = "";
      }
    });
  }
  function ownerPreview(tab) {
    const panel = (title, content) => `<article class="preview-panel"><h3>${escape(title)}</h3><div>${content}</div></article>`;
    const field = (label, value = "", type = "text") => `<label>${escape(label)}<input type="${type}" value="${escape(value)}" readonly></label>`;
    const select = (label, values) => `<label>${escape(label)}<select tabindex="0" aria-readonly="true">${values.map(value => `<option>${escape(value)}</option>`).join("")}</select></label>`;
    const button = label => `<button type="button">${escape(label)}</button>`;
    const table = (headers, rows) => `<div class="preview-table-scroll"><table class="color-head"><thead><tr>${headers.map(value => `<th style="--head:${headColor(value)}">${escape(value)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${value && typeof value === "object" && value.html ? value.html : escape(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    const cards = values => `<div class="preview-cards">${values.map(([label, value]) => `<article><span>${escape(label)}</span><strong>${escape(value)}</strong><small>Sample preview data</small></article>`).join("")}</div>`;
    const periods = labels => `<div class="preview-actions">${labels.map(button).join("")}</div>`;
    const employees = bookingEnabled ? config.barbers.map(staff => staff.name) : ["Demo Shop Owner", "Demo Shop Assistant"];
    let content;
    switch (tab.id) {
      case "business-status":
        content = panel("Shop Status", `<p>OPEN</p>${button("Open / Close shop")}`) +
          panel("Normal Business Hours", config.shop.hours.map(hour => `<p>${escape(hour.days)}: ${escape(hour.hours)}</p>${button("Edit hours")}`).join("")) +
          panel("Schedule a Shop Closure", `<div class="preview-fields">${field("Closure Date", "", "date")}${field("Start Time", "09:00", "time")}${field("End Time", "17:00", "time")}${field("Internal Note", "Sample holiday closure")}</div>
          ${periods(["+ Schedule a Closure", "Close rest of today", "Review affected customers", "Confirm closure"])}`) +
          panel("Scheduled Shop Closures", "<p>No sample closures scheduled.</p>");
        break;
      case "schedule":
        content = panel("Employee Schedule", `<div class="preview-fields">${select("Employee", employees)}${field("Week of", api.dates()[0], "date")}</div>
          ${table(["Day", "Employee", "Start", "End"], ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(day => [day, employees[0], "9:00 AM", "5:00 PM"]))}
          ${periods(bookingEnabled ? ["Edit schedule", "Save schedule"] : ["Edit schedule", "Save schedule", "Request time off"])}`) +
          panel("Time-Off Requests", table(["Employee", "Day", "Reason", "Status"], [[employees.at(-1), "Next Friday", "Sample request", "Awaiting review"]]) + periods(["Approve", "Decline"]));
        break;
      case "services":
        content = panel("Services & Pricing", `<p>Update names, prices, descriptions and appointment duration.</p>
          ${table(["Name", "Price", "Description"], bookingEnabled ? config.services.map(service => [service.name, money(service.price * 100), service.description]) :
            config.products.map(product => [product.name, money(product.priceCents), product.description]))}${button("Manage Services")}`);
        break;
      case "products":
        content = panel("Product Catalog", table(["Product", "Price", "Weight", "Item dimensions"], config.products.map(product =>
          [product.name, money(product.priceCents), `${product.weight} lb`, `${product.box.join(" x ")} in`])) +
          periods(["Add product", "Edit product", "Hide product"])) +
          panel("Product Details", `<div class="preview-fields">${field("Product name", "Sample coastal keepsake")}${field("Price", "18.00", "number")}
          ${field("Description", "A locally inspired gift")}${field("SKU", "DEMO-GIFT-001")}</div>${button("Save product")}`);
        break;
      case "inventory":
      case "receiving":
      case "outgoing":
      case "low-stock": {
        const state = api.read(localStorage, config);
        const stockRows = config.products.map(product => [product.name, String(api.stock(config, state, product.id)),
          product.id === "canvas-tote" ? "Out of stock" : api.stock(config, state, product.id) <= 3 ? "Low stock" : "In stock"]);
        content = cards([["Receiving", "Incoming goods"], ["Outgoing", "Leaving on orders"], ["Low-stock alerts", "Restock reminders"]]) +
          panel("Inventory Overview", table(["Product", "Available", "Status"], stockRows) + button("Adjust stock")) +
          panel("Receiving - Incoming", `<div class="preview-fields">${select("Product", config.products.map(product => product.name))}
          ${field("Quantity received", "12", "number")}${field("Supplier", "Demo local supplier")}${field("Reference", "DEMO-DELIVERY-001")}</div>${button("Receive inventory")}`) +
          panel("Outgoing - Leaving on Orders", table(["Order", "Product", "Quantity", "Status"], [["DEMO-EXAMPLE", "Lobster Coffee Mug", "2", "Packed"]]) +
          button("Review outgoing")) +
          panel("Low-stock Alerts", table(["Product", "Available", "Action"], stockRows.filter(row => row[2] !== "In stock").map(row => [row[0], row[1], "Reorder"])) +
          periods(["Set alert threshold", "Create reorder"]));
        break;
      }
      case "shipping":
        content = cards([["Labels", "2 sample labels"], ["Carriers", "USPS / UPS / FedEx"], ["Tracking", "Demo only"]]) +
          panel("All Shipping Labels", table(["Order", "Box", "Carrier", "Tracking", "Status"], [
            ["DEMO-EXAMPLE", "Box 1 of 2", "USPS", "9400000000000000000001 (demo)", "Shipped"],
            ["DEMO-EXAMPLE", "Box 2 of 2", "USPS", "9400000000000000000002 (demo)", "Shipped"]
          ]) + periods(["View label", "Print labels", "Track shipment"])) +
          panel("Carriers", select("Default carrier", ["USPS", "UPS", "FedEx"]) + button("Save carrier"));
        break;
      case "employees":
        content = panel("Employees", table(["Name", "Role", "Status"], employees.map((name, index) => [name, index ? "Employee" : "Owner", "Active"])) +
          periods(["Add employee", "Edit employee"]) +
          (bookingEnabled ? `<div class="staff-photo-controls">${config.barbers.map((staff, index) =>
            `<section><h3>${escape(staff.name)}</h3>${barberPhotoControl(staff, index, api.read(localStorage, config))}</section>`).join("")}</div>` : "")) +
          (bookingEnabled ? `<article class="preview-panel preview-performance"><header><h3>Employee Performance</h3>
            <label>Show: <select aria-label="Performance period"><option selected>Today</option><option>Past Week</option>
              <option>Past Month</option><option>Past Year</option></select></label></header><div>${select("Employee", employees)}</div></article>` :
            periods(["Today", "Past Week", "Past Month", "Past Year"]) + panel("Employee Performance", select("Employee", employees))) +
          cards(bookingEnabled ? (() => {
            const done = allTickets(api.read(localStorage, config)).filter(item => item.status === "Finished" && counted(item));
            const revenue = done.reduce((sum, item) => sum + ticketListPrice(item), 0), tips = done.reduce((sum, item) => sum + (item.tipCents || 0), 0);
            return [["Completed Appointments", String(done.length)], ["Completed Service Hours", (done.length * 0.5).toFixed(1)], ["Service Revenue", money(revenue)], ["Tips", money(tips)], ["Total Collected", money(revenue + tips)]];
          })() :
            [["Orders Packed", "6"], ["Hours Worked", "8.0"], ["Order Revenue", "$168.00"], ["Items Received", "24"], ["Orders Shipped", "5"]]) +
          panel("Completed Transactions - Today", table(["Employee", "Customer", bookingEnabled ? "Service" : "Order", "Revenue"],
            bookingEnabled ? (() => {
              const done = allTickets(api.read(localStorage, config)).filter(item => item.status === "Finished" && counted(item));
              return done.length ? done.map(item => [staffName(item), item.name, serviceName(item), money(ticketListPrice(item) + (item.tipCents || 0))]) : [["—", "Nothing closed out yet", "—", "$0.00"]];
            })() : [[employees[0], "Demo Guest", "DEMO-EXAMPLE", "$28.00"]]) + button("View transaction"));
        break;
      case "performance": {
        // 11/23 (Tom): its own tab under Employees — what each barber did, and how they run the chair
        const all = allTickets(api.read(localStorage, config)).filter(counted);
        const done = all.filter(item => item.status === "Finished");
        const revenue = done.reduce((sum, item) => sum + ticketListPrice(item), 0), tips = done.reduce((sum, item) => sum + (item.tipCents || 0), 0);
        content = `<article class="preview-panel preview-performance"><header><h3>Employee Performance</h3>
            <label>Show: <select aria-label="Performance period"><option selected>Today</option><option>Past Week</option>
              <option>Past Month</option><option>Past Year</option></select></label></header><div>${select("Employee", employees)}</div></article>` +
          cards([["Completed Appointments", String(done.length)], ["Completed Service Hours", (done.length * 0.5).toFixed(1)], ["Service Revenue", money(revenue)], ["Tips", money(tips)], ["Total Collected", money(revenue + tips)]]) +
          `<h3 class="employee-ontime-heading">On Time &amp; Pace</h3>` +
          cards([["Average Cut Time", done.length ? "30 min" : "—"], ["Started Late", "0"], ["Ran Long", "0"],
            ["No-Shows", String(all.filter(item => item.status === "No-show").length)], ["Canceled", String(all.filter(item => item.status === "Canceled").length)]]) +
          panel("Completed Transactions - Today", done.length ? table(["Employee", "Customer", "Service", "Revenue"], done.map(item => [staffName(item), item.name, serviceName(item), money(ticketListPrice(item) + (item.tipCents || 0))]))
            : "<p>Nothing closed out yet. Clear a paid ticket in Appointments and it shows here.</p>");
        break;
      }
      case "customers":
        content = panel("Customer List", field("Search customers", "") +
          table(["Customer", bookingEnabled ? "Visits" : "Orders", "Last activity", "Total spent"], [
            ["Demo Guest", "3", "Sample day", "$84.00"],
            ["Sample Shopper", "2", "Previous sample day", "$56.00"]
          ]) + periods(["View customer", "Add customer"])) +
          panel(bookingEnabled ? "Visit History" : "Order History", table(
            ["Customer", "Date", bookingEnabled ? "Service" : "Order", "Status", "Total"], [
              ["Demo Guest", "Sample day", bookingEnabled ? "Classic Cut" : "DEMO-EXAMPLE-1", "Completed", "$28.00"],
              ["Demo Guest", "Previous sample day", bookingEnabled ? "Classic Cut" : "DEMO-EXAMPLE-2", "Completed", "$28.00"]
            ]) + button("Open history"));
        break;
      case "sales-reports":
        if (bookingEnabled) { content = salesReportPage({ panel, table, cards }); break; }
        content = periods(["Day", "Week", "Month", "Year"]) +
          cards([[bookingEnabled ? "Completed Visits" : "Completed Orders", "12"], ["Gross Sales", "$480.00"],
            ["Discounts", "$24.00"], ["Net Sales", "$456.00"], ["Average Sale", "$38.00"]]) +
          panel("Sales Summary", table(["Period", bookingEnabled ? "Visits" : "Orders", "Gross", "Discounts", "Net"], [
            ["Sample day", "12", "$480.00", "$24.00", "$456.00"],
            ["Previous sample day", "8", "$320.00", "$16.00", "$304.00"]
          ]) + periods(["View report", "Export report"]));
        break;
      case "settings":
        content = panel("Business Hours", config.shop.hours.map(hour =>
          `<p>${escape(hour.days)}: ${escape(hour.hours)}</p>`).join("") + button("Edit business hours")) +
          panel("Contact Info", `<div class="preview-fields">${field("Phone", config.shop.phoneDisplay)}${field("Email", config.shop.email)}</div>`) +
          panel("Notifications", `<div class="preview-fields">${select("Owner email alerts", ["Enabled", "Disabled"])}
            ${select("Customer notifications", ["Enabled", "Disabled"])}</div>`) +
          (storeEnabled ? panel("Pickup & Tax", `<div class="preview-fields">${select("Local pickup", ["Enabled", "Disabled"])}
            ${field("Pickup instructions", "Collect your order during shop hours.")}${field("Sample tax rate (%)", "5.5", "number")}</div>
            <p>Sample settings only. Demo checkout adds 5.5% Maine sales tax.</p>`) : "") + periods(["Save settings"]);
        break;
      case "fin-income":
      case "fin-expenses":
      case "financials": {
        if (!bookingEnabled) {
          content = periods(["Day", "Week", "Month", "Year"]) + cards([["Total Income", "$450.00"], ["Order Revenue", "$450.00"], ["Outgoing", "$120.00"], ["Net", "$330.00"]]) +
            panel("Outgoing Bills / Expenses", table(["Expense", "Amount", "Due", "Recurring", "Status"], [["Sample rent", "$120.00", "This month",
              // 11/24 (Tom): same Recurring checkbox + ▾ how often as the real Business Pro Office
              { html: `<span class="fin-freq-cell"><input type="checkbox" class="fin-rec-box" checked aria-label="Sample rent repeats"><select class="fin-freq" aria-label="How often sample rent repeats">${["Daily", "Weekly", "Monthly", "Yearly"].map(x => `<option${x === "Monthly" ? " selected" : ""}>${x}</option>`).join("")}</select><button type="button" class="fin-freq-arrow" tabindex="-1" aria-hidden="true" onclick="const s=this.previousElementSibling;s.focus();try{s.showPicker()}catch(e){s.click()}">▾</button></span>` },
              "Unpaid"]]) + periods(["Mark paid", "Delete"]));
          break;
        }
        // 11/22 (Tom): follow the money — the same tickets as the calendar and Completed Appointments
        // 11/23 (Tom): like his first day ever — only what he's closed out on the calendar counts
        const tickets = allTickets(api.read(localStorage, config)).filter(item => !item.leftover && counted(item));
        const done = tickets.filter(item => item.status === "Finished");
        const services = done.reduce((sum, item) => sum + ticketListPrice(item), 0), tips = done.reduce((sum, item) => sum + (item.tipCents || 0), 0);
        const fees = tickets.reduce((sum, item) => sum + (item.lateFeeCents || 0), 0), outgoing = 0;
        const sheet = (headers, rows) => `<div class="preview-table-scroll"><table class="preview-sheet color-head"><thead><tr>${headers.map(value => `<th style="--head:${headColor(value)}">${escape(value)}</th>`).join("")}</tr></thead>
          <tbody>${rows.map(row => `<tr${row.total ? ' class="sheet-total"' : ""}>${row.cells.map(value => `<td>${escape(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
        // 11/23 (Tom): Summary, Income and Expenses are each their own page
        const summaryPage = periods(["Day", "Week", "Month", "Year", "💾 Save Today", "📊 Spreadsheet"]) +
          panel("Summary — the sample day", sheet(["", "Amount"], [
            { cells: [`Services (${done.length} paid tickets)`, money(services)] }, { cells: ["Tips", money(tips)] }, { cells: ["Late-cancel & no-show fees (20%)", money(fees)] },
            { cells: ["Money in", money(services + tips + fees)], total: true }, { cells: ["Money out (paid today)", money(outgoing)] },
            { cells: ["Net for the day", money(services + tips + fees - outgoing)], total: true }]));
        const incomePage = panel("Income — every paid ticket", sheet(["Ticket", "Time", "Customer", "Barber", "Service", "Price", "Tip", "Total"], [
            ...done.map(item => ({ cells: [ticketNo(item), api.timeLabel(item.time), item.name, staffName(item), serviceName(item), money(ticketListPrice(item)), money(item.tipCents || 0), money(ticketListPrice(item) + (item.tipCents || 0))] })),
            { cells: ["", "", "", "", "", money(services), money(tips), money(services + tips)], total: true }])) +
          (done.length || fees ? "" : `<p class="fresh-start-note">Nothing closed out yet. In Appointments, tap a ticket's Clear or Close out button and watch it land here.</p>`);
        const expensesPage = panel("Expenses", sheet(["Expense", "Amount", "Status"], [{ cells: ["Rent", "$800.00", "Due the 1st"] }])) + periods(["Add Bill / Expense", "Mark paid"]);
        content = tab.id === "fin-income" ? incomePage : tab.id === "fin-expenses" ? expensesPage : summaryPage;
        break;
      }
      case "photos":
        content = panel("Photos Waiting for Your Approval", "<p>No sample photos awaiting review.</p>" + periods(["Approve photo", "Decline photo"])) +
          panel(bookingEnabled ? "Barber Photo Manager" : "Shop Photo Manager", select("Profile", employees) +
            `<div class="preview-gallery">${config.photos.map(photo => image(photo.src, photo.alt)).join("")}</div>${periods(["Upload profile photo", "Add gallery photos", "Remove photo"])}`);
        break;
      case "announcements":
        content = panel("Announcement or Promotion Request", `<div class="preview-fields">${field("Title", "Welcome to our shop")}
          <label>Message<textarea readonly rows="4">Sample announcement: thank you for shopping local.</textarea></label>
          ${select("Type", ["Announcement", "Promotion"])}${select("Audience", ["Shop-wide", "Specific employee"])}${field("Expires", "", "datetime-local")}</div>${button("Submit for owner review")}`) +
          panel("Owner Workspace", "<p>Sample announcement · Pending review</p>" + periods(["Approve", "Edit", "Remove"]));
        break;
      case "business":
        content = panel("Customer-facing business details", `<div class="preview-fields">${field("Business name", config.shop.name)}${field("Phone", config.shop.phoneDisplay)}
          ${field("Address line 1", config.shop.addressLine1)}${field("Address line 2", config.shop.addressLine2)}${field("Customer contact email", config.shop.email)}</div>${button("Save business info")}`) +
          panel("New Booking Texts", (() => {
            const alerts = readBookingAlerts();
            const staffRows = config.barbers.filter(staff => staff.id !== "owner").map(staff => `<p class="booking-alert-name">${escape(staff.name)}</p>
              <div class="preview-fields booking-alert-row" data-alert-staff="${escape(staff.id)}"><label>Their cell number<input type="tel" inputmode="tel" placeholder="207-555-0123" value="${escape(alerts.staff[staff.id]?.phone || "")}" data-alert-phone></label>
              <label class="booking-alert-check"><input type="checkbox" data-alert-on${alerts.staff[staff.id]?.on ? " checked" : ""}> <span>Text them their new bookings (they said OK) <small>Reply STOP to opt out</small></span></label></div>`).join("");
            return `<p>Get a text the moment a customer books online: ticket #, name, phone, service, day and time. Only turn it on for people who said OK to the texts.</p>
              <div class="preview-fields booking-alert-row"><label>Your cell number<input type="tel" inputmode="tel" placeholder="207-555-0123" id="demo-alert-owner-phone" value="${escape(alerts.owner.phone || "")}"></label>
              <label class="booking-alert-check"><input type="checkbox" id="demo-alert-owner-on"${alerts.owner.on ? " checked" : ""}> <span>Text me every new booking <small>Reply STOP to opt out</small></span></label></div>${staffRows}
              <button type="button" id="demo-alert-save">Save new booking texts</button><p class="booking-alert-msg" id="demo-alert-msg" role="status"></p>`;
          })());
        break;
      case "cancellations": {
        // 11/22 (Tom): the sample day's real tickets — look only
        // 11/23 (Tom): no-shows land here too once they're closed out
        // 11/23 (Tom): they land here once they're closed out on the calendar
        const canceled = allTickets(api.read(localStorage, config)).filter(item => (item.status === "Canceled" || item.status === "No-show") && counted(item));
        content = panel("Cancellation History", canceled.length ? table(["Ticket", "Date", "Time", "Customer", "Service", "Employee", "Type", "Canceled By", "20% fee", "Refunded"],
          canceled.map(item => [ticketNo(item), item.date, api.timeLabel(item.time), item.name, serviceName(item), staffName(item), item.status === "No-show" ? "No-show" : item.lateFeeCents ? "Late cancel" : "Canceled",
            item.status === "No-show" ? "—" : item.canceledBy || "Shop", item.lateFeeCents ? money(item.lateFeeCents) : "—", item.refundCents ? money(item.refundCents) : "—"])) : "<p>No cancellations yet. Close out a no-show or a canceled ticket in Appointments and it lands here.</p>") +
          panel("Late Cancel – 20% Fee", "<p>Customers who cancel inside 24 hours owe 20% of the service. The fee shows up in Financials.</p>");
        break;
      }
      case "completed": {
        const done = allTickets(api.read(localStorage, config)).filter(item => item.status === "Finished" && counted(item));
        const total = done.reduce((sum, item) => sum + ticketListPrice(item) + (item.tipCents || 0), 0);
        content = panel("Completed Appointments", done.length ? table(["Ticket", "Time", "Customer", "Barber", "Service", "Paid", "Price", "Tip", "Total"],
          [...done.map(item => [ticketNo(item), api.timeLabel(item.time), item.name, staffName(item), serviceName(item), item.paidOnline ? "Online" : "At the shop",
            money(ticketListPrice(item)), money(item.tipCents || 0), money(ticketListPrice(item) + (item.tipCents || 0))]),
           ["", "", "", "", "", "", "", "Total", money(total)]]) : "<p>Nothing here yet. Finish a ticket in Appointments, then tap its Clear button, and it lands here.</p>");
        break;
      }
      case "uncompleted": {
        const tickets = allTickets(api.read(localStorage, config));
        const leftover = tickets.filter(item => item.leftover && !item.closedOut), late = tickets.filter(item => item.lateFeeCents && item.status === "Canceled" && counted(item));
        content = panel("Uncompleted Appointments", `<p>Appointments from past days that were never marked done or no-show. Close each one out.</p>` +
          (leftover.length ? table(["Ticket", "Date", "Time", "Customer", "Service", "Barber"], leftover.map(item => [ticketNo(item), item.date, api.timeLabel(item.time), item.name, serviceName(item), staffName(item)])) : "<p>Everything is closed out.</p>") +
          periods(["Complete", "No-show", "Owner override"])) +
          panel("Late Cancel - 20% Fee", late.length ? table(["Ticket", "Time", "Customer", "Service", "Fee"], late.map(item => [ticketNo(item), api.timeLabel(item.time), item.name, serviceName(item), money(item.lateFeeCents)])) : "<p>No late cancellations.</p>") +
          panel("Override log", "<p>No overrides.</p>");
        break;
      }
      default:
        content = panel(ownerTabLabel(tab), `<div class="preview-fields">${select("Employee", employees)}${field("Day", api.dates()[0], "date")}</div>${periods(["Previous Day", "Today", "Next Day", "Week View"])}
          ${table(["Time", ...employees], ["9:00 AM", "10:00 AM", "11:00 AM", "12:00 PM", "1:00 PM", "2:00 PM", "3:00 PM", "4:00 PM"].map((time, index) =>
            [time, ...employees.map((name, employee) => index === employee ? "Demo Guest - Sample appointment" : "Available")]))}${button("Open appointment")}`);
    }
    return `<section class="owner-preview-page">
      <div class="preview-heading"><h2>${escape(ownerTabLabel(tab))}</h2><p>Demo data only. Explore the layout without changing your shop.</p></div>
      <div class="owner-preview-controls">${content}</div></section>`;
  }
  function showPreviewPopup() {
    clearTimeout(previewPopupTimer);
    const popup = $("owner-preview-popup");
    popup.hidden = false;
    popup.classList.remove("preview-popup-fading");
    previewPopupTimer = setTimeout(() => {
      popup.classList.add("preview-popup-fading");
      previewPopupTimer = setTimeout(() => { popup.hidden = true; }, 300);
    }, 5000);
  }
  // ---- 11/23 (Tom): Sales Reports that work — the year a tax person needs, to view and to download ----
  // Sample shop numbers for the months so far this year, plus whatever the visitor closes out on the calendar.
  function salesYear() {
    const now = new Date(), year = now.getFullYear(), months = now.getMonth() + 1;
    const visits = [182, 171, 204, 215, 228, 246, 251, 247, 219, 212, 196, 188];
    const avg = Math.round(config.services.reduce((sum, service) => sum + Number(service.price || 0), 0) / Math.max(1, config.services.length) * 100);
    const done = allTickets(api.read(localStorage, config)).filter(item => counted(item));
    return Array.from({ length: months }, (_, index) => {
      const thisMonth = index === months - 1;
      const count = Math.round(visits[index] * (thisMonth ? now.getDate() / 30 : 1));
      const extra = thisMonth ? done.filter(item => item.status === "Finished") : [];
      const services = count * avg + extra.reduce((sum, item) => sum + ticketListPrice(item), 0);
      const tips = Math.round(count * avg * 0.14) + extra.reduce((sum, item) => sum + (item.tipCents || 0), 0);
      const fees = Math.round(count / 40) * Math.round(avg * 0.2) + (thisMonth ? done.reduce((sum, item) => sum + (item.lateFeeCents || 0), 0) : 0);
      const refunds = (thisMonth ? done.reduce((sum, item) => sum + (item.refundCents || 0), 0) : 0) + Math.round(count / 60) * avg;
      const expenses = { Rent: 80000, Utilities: 13500 + (index % 3) * 1200, Supplies: 6000 + (index % 4) * 1500, "Business Pro plan": 8900, "Card processing": Math.round((services + tips) * 0.6 * 0.029) };
      return { month: new Date(year, index, 1).toLocaleDateString("en-US", { month: "long" }), visits: count + extra.length, services, tips, fees, refunds, expenses };
    });
  }
  function salesTotals(rows) {
    const sum = key => rows.reduce((total, row) => total + row[key], 0);
    const expenseNames = Object.keys(rows[0].expenses);
    const expenses = Object.fromEntries(expenseNames.map(name => [name, rows.reduce((total, row) => total + row.expenses[name], 0)]));
    const out = Object.values(expenses).reduce((total, value) => total + value, 0);
    const income = sum("services") + sum("tips") + sum("fees") - sum("refunds");
    return { visits: sum("visits"), services: sum("services"), tips: sum("tips"), fees: sum("fees"), refunds: sum("refunds"), income, expenses, out, net: income - out };
  }
  function salesReportPage({ panel, table, cards }) {
    const rows = salesYear(), total = salesTotals(rows), year = new Date().getFullYear();
    const monthOut = row => Object.values(row.expenses).reduce((sum, value) => sum + value, 0);
    const monthIn = row => row.services + row.tips + row.fees - row.refunds;
    return `<div class="sales-report-live">${cards([["Visits this year", String(total.visits)], ["Money in", money(total.income)], ["Money out", money(total.out)], ["Net profit", money(total.net)]])}
      <div class="preview-actions sales-report-buttons"><button type="button" data-sales-report="view">View Report</button>
      <button type="button" data-sales-report="csv">📊 Export Spreadsheet</button><button type="button" data-sales-report="pdf">📄 Export PDF</button></div>
      <p class="sales-report-note">Sample numbers for the demo shop's year so far, plus anything you've closed out in Appointments. This is the page you hand your tax person.</p>
      <div class="sales-report-sheet" id="sales-report-sheet" hidden>
      <h3>${escape(config.shop.name)} — ${year} Year-to-Date Report</h3>
      ${panel("Income", table(["", "Amount"], [["Services", money(total.services)], ["Tips", money(total.tips)], ["No-show & late-cancel fees (20%)", money(total.fees)],
        ["Refunds given back", `−${money(total.refunds)}`], ["Total money in", money(total.income)]]))}
      ${panel("Expenses (write-offs)", table(["Expense", "Amount"], [...Object.entries(total.expenses).map(([name, value]) => [name, money(value)]), ["Total money out", money(total.out)]]))}
      ${panel("Net profit", table(["", "Amount"], [["Money in", money(total.income)], ["Money out", money(total.out)], ["Net profit", money(total.net)],
        ["Sales tax collected", "$0.00 (no products sold)"]]))}
      ${panel("Month by month", table(["Month", "Visits", "Services", "Tips", "Fees", "Refunds", "Money in", "Money out", "Net"],
        rows.map(row => [row.month, String(row.visits), money(row.services), money(row.tips), money(row.fees), money(row.refunds), money(monthIn(row)), money(monthOut(row)), money(monthIn(row) - monthOut(row))])))}
      </div></div>`;
  }
  function saveBookingAlerts() {
    {
      const msg = $("demo-alert-msg");
      const owner = { phone: $("demo-alert-owner-phone").value.trim(), on: $("demo-alert-owner-on").checked };
      const bad = [];
      if (owner.on && owner.phone && alertDigits(owner.phone).length !== 10) bad.push("your cell number");
      const staff = {};
      document.querySelectorAll("[data-alert-staff]").forEach(row => {
        const entry = { phone: row.querySelector("[data-alert-phone]").value.trim(), on: row.querySelector("[data-alert-on]").checked };
        const person = config.barbers.find(item => item.id === row.dataset.alertStaff);
        if (entry.on && alertDigits(entry.phone).length !== 10) bad.push(`${person?.name || "a staff member"}'s cell number`);
        staff[row.dataset.alertStaff] = entry;
      });
      if (bad.length) { msg.textContent = `Type a 10-digit number for ${bad.join(" and ")}.`; return; }
      try { localStorage.setItem(BOOKING_ALERTS_KEY, JSON.stringify({ owner, staff })); } catch { /* private mode */ }
      msg.textContent = owner.on || Object.values(staff).some(item => item.on)
        ? "Saved. Book a cut on your site and you'll see the text you'd get." : "Saved. New booking texts are off.";
    }
  }
  function setupSalesReport() {
    const sheet = $("sales-report-sheet");
    document.querySelectorAll("[data-sales-report]").forEach(button => button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      const kind = button.dataset.salesReport, rows = salesYear(), total = salesTotals(rows), year = new Date().getFullYear();
      const name = `${config.shop.name.replace(/[^A-Za-z0-9]+/g, "-")}-${year}-report`;
      if (kind === "view") {
        sheet.hidden = !sheet.hidden;
        button.textContent = sheet.hidden ? "View Report" : "Hide Report";
        if (!sheet.hidden) sheet.scrollIntoView({ block: "start", behavior: "smooth" });
        return;
      }
      if (kind === "csv") {
        const dollars = cents => (cents / 100).toFixed(2), expenseNames = Object.keys(total.expenses);
        const lines = [[`${config.shop.name} ${year} year-to-date report (demo numbers)`], [],
          ["Month", "Visits", "Services", "Tips", "Fees", "Refunds", ...expenseNames, "Net"],
          ...rows.map(row => [row.month, row.visits, dollars(row.services), dollars(row.tips), dollars(row.fees), dollars(row.refunds), ...expenseNames.map(n => dollars(row.expenses[n])),
            dollars(row.services + row.tips + row.fees - row.refunds - Object.values(row.expenses).reduce((sum, value) => sum + value, 0))]),
          ["Total", total.visits, dollars(total.services), dollars(total.tips), dollars(total.fees), dollars(total.refunds), ...expenseNames.map(n => dollars(total.expenses[n])), dollars(total.net)]];
        const csv = lines.map(line => line.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
        link.download = `${name}.csv`;
        document.body.appendChild(link); link.click(); link.remove();
        return;
      }
      // PDF: the report on its own page, then the print box (pick "Save as PDF")
      const win = window.open("", "_blank");
      if (!win) { sheet.hidden = false; window.print(); return; }
      win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escape(name)}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}
        table{border-collapse:collapse;width:100%;margin:6px 0 18px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;font-size:13px}h3{margin:18px 0 6px}
        .preview-panel h3{font-size:16px}</style></head><body>${sheet.innerHTML}<p style="font-size:12px;color:#555">Demo numbers — Business Pro Local</p></body></html>`);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 300);
    }));
  }
  function setupOwnerPreview() {
    const controls = document.querySelector(".owner-preview-controls");
    if (!controls) return;
    const block = event => {
      if (event.target.closest(".staff-photo-controls, .sales-report-live")) return;
      if (!event.target.closest("button, input, select, textarea, label, a")) return;
      event.preventDefault();
      event.stopPropagation();
      showPreviewPopup();
    };
    controls.addEventListener("click", block, true);
    controls.addEventListener("pointerdown", block, true);
    controls.addEventListener("keydown", event => {
      if (event.key !== "Tab" && !((event.ctrlKey || event.metaKey) && ["c", "a"].includes(event.key.toLowerCase()))) block(event);
    }, true);
    controls.querySelectorAll("input, textarea").forEach(input => {
      if (!input.closest(".staff-photo-controls")) input.readOnly = true;
    });
    controls.addEventListener("submit", event => { event.preventDefault(); showPreviewPopup(); });
  }
  function renderDashboard() {
    clearTimeout(previewPopupTimer);
    ownerCalendarObserver?.disconnect();
    const state = api.read(localStorage, config);
    const own = (bookingEnabled ? state.bookings : state.orders).filter(item => !item.example && !item.manual).at(-1);
    if (!own) {
      dashboardOpen = false;
      document.body.classList.remove("demo-owner-open");
      app.classList.toggle("has-customer-ads", ADS_ENABLED && pageName === "home");
      document.querySelector(".shop-header").hidden = false; document.querySelectorAll(".ad-mobile-row").forEach(el => { el.hidden = false; });
      $("demo-content").innerHTML = `<section style="text-align:center"><h2>Customer first</h2><p>Complete a demo ${bookingEnabled ? "booking" : "checkout"} before building your daily dashboard.</p><a class="book-button" href="index.html">Back to the customer site</a></section>`;
      return;
    }
    const seeded = state;
    app.classList.remove("has-customer-ads");
    app.classList.remove("barber-customer-demo");
    const activeTab = ownerTabs.flatMap(tab => [tab, ...(tab.children || [])]).find(tab => tab.id === dashboardView);
    const title = activeTab ? ownerTabLabel(activeTab) : "Dashboard";
    const preview = activeTab && !activeTab.live;
    const showMenuOnLanding = !ownerMenuShown;
    if (showMenuOnLanding) {
      ownerMenuShown = true;
      ownerMenuOpen = window.matchMedia("(max-width: 900px)").matches;
    }
    document.body.classList.add("demo-owner-open");
    document.querySelector(".shop-header").hidden = true; document.querySelectorAll(".ad-mobile-row").forEach(el => { el.hidden = true; });
    document.title = `${visitor?.business || config.shop.name} | ${title} Demo`;
    setDemoIndexing(true);
    const records = [own];
    const finished = own.status === "Finished";
    const price = bookingEnabled ? own.status === "Canceled" ? 0 : (config.services.find(service => service.id === own.serviceId)?.price || 0) * 100 : own.totalCents;
    const complete = bookingEnabled ? finished || own.status === "Canceled" : ["Shipped", "Ready for pickup"].includes(own.status);
    // 11/23 (Tom): picking a tab redraws the portal — keep the side menu scrolled where it was (it jumped back to Dashboard)
    const menuScroll = document.querySelector("#daily-dashboard .sidebar")?.scrollTop || 0;
    requestAnimationFrame(() => { const menu = document.querySelector("#daily-dashboard .sidebar"); if (menu) menu.scrollTop = menuScroll; });
    $("demo-content").innerHTML = `<section id="daily-dashboard"><div class="app"><aside class="sidebar${ownerMenuOpen ? " owner-menu-open" : ""}${ownerMenuCollapsed ? " owner-menu-collapsed" : ""}">
      <button type="button" class="mobile-menu-toggle${ownerTabs.some(tab => tab.live && tab.id !== "dashboard" && !visitedLiveTabs.has(tab.id)) ? " owner-live-blink" : ""}" id="owner-menu-toggle" aria-expanded="${ownerMenuOpen}" aria-controls="owner-tabs">
        &#9776; Menu &middot; <span>${escape(title)}</span></button><div class="brand">
      <div class="business-name"><strong>${escape(visitor?.business || config.shop.name)}</strong></div>
      <h1>BUSINESS PRO</h1><p>Office</p></div>
      <nav class="nav" id="owner-tabs" aria-label="Business Pro Office menu">${ownerNavigation()}</nav>
      <div class="support-box"><h3>Need Help?</h3><p>Having a problem with your website or Business Pro Office? Contact Business Pro directly.</p>
      <div class="support-buttons"><button type="button" aria-disabled="true">&#9993; Email Me</button><button type="button" aria-disabled="true">&#128172; Text Me</button></div></div></aside>
      <main class="main"><header class="topbar"><div><h2>${title}</h2><div class="note" style="font-size:12px;color:#777">Business: ${escape(visitor?.business || config.shop.name)} - demo mode</div></div>
      <div class="access-controls"><span class="signed-in-badge">Signed in: Owner</span><div class="date">${escape(new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }))}</div>
      <button type="button" class="lock-btn" id="demo-lock">Lock</button></div></header>
      <div class="content">${dashboardView !== "dashboard" && !/^dash-[123]$/.test(dashboardView) ? `<button type="button" class="back-to-dashboard" id="back-to-dashboard">&#8592; Go back to Dashboard</button>` : ""}${preview ? ownerPreview(activeTab) : dashboardView === "appointments" && bookingEnabled ? ownerCalendarPanel(seeded) :
        dashboardView === "orders" ? `<section class="page active" id="dashboard">${orderLookupPanel(own)}${selectedOrderNumber === orderNumber(own) ? ordersPanel(records, seeded) + shippingPanel(records, seeded) : sampleOrderPanel(selectedOrderNumber)}</section>` : `<section class="page active${bookingEnabled ? " barber-owner-dashboard" : ""}" id="dashboard">
      ${bookingEnabled ? `<div class="shop-owner-banner" role="note"><strong>SHOP OWNER VIEW</strong><span>Here's what the shop sees the second a customer books.</span></div>` : ""}
      ${bookingEnabled ? morningBrief(records, seeded, complete, price) : `<div class="section-heading"><h2>Good Morning</h2><p>Here is what is happening at your shop today.</p></div>
      <div class="cards"><div class="card"><span>Today's Orders</span><strong>1</strong><small>${complete ? 0 : 1} remaining today</small></div>
      <div class="card"><span>To Pack & Ship</span><strong>${complete ? 0 : 1}</strong><small>Orders awaiting fulfillment</small></div>
      ${storeEnabled ? `<div class="card"><span>Today's Sales</span><strong>${money(complete ? price : 0)} earned</strong><small>of ${money(price)} booked - orders only</small></div>` : ""}</div>
      ${ordersPanel(records, seeded) + shippingPanel(records, seeded)}`}</section>`}
      </div></main></div>${bookingEnabled && !preview ? appointmentDialog() : ""}
      <div id="owner-preview-popup" class="owner-preview-popup" role="status" aria-live="polite" hidden><p>This works in your real portal.</p>
      <div><button type="button" data-preview-live="${bookingEnabled ? "appointments" : "orders"}">Try ${bookingEnabled ? "Appointments" : "Orders"} &#8594;</button>
      <a href="${plansLink}">See plans</a></div></div></section>`;
    $("demo-lock").addEventListener("click", () => { location.href = "index.html"; });
    $("order-lookup")?.addEventListener("click", () => {
      orderListOpen = !orderListOpen;
      $("order-lookup-list").hidden = !orderListOpen;
      $("order-lookup").setAttribute("aria-expanded", String(orderListOpen));
      document.querySelector(".order-lookup-caret").innerHTML = orderListOpen ? "&#9652;" : "&#9662;";
    });
    document.querySelectorAll("[data-order-number]").forEach(option => option.addEventListener("click", () => action(() => {
      selectedOrderNumber = Number(option.dataset.orderNumber);
      orderListOpen = false;
      renderDashboard();
    })));
    $("back-to-dashboard")?.addEventListener("click", () => action(() => {
      dashboardView = "dashboard";
      renderDashboard();
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }));
    $("owner-menu-toggle").addEventListener("click", () => {
      if (window.matchMedia("(min-width: 901px)").matches) { // computers: fold the side tabs away / back
        ownerMenuCollapsed = !ownerMenuCollapsed;
        document.querySelector("#daily-dashboard .sidebar")?.classList.toggle("owner-menu-collapsed", ownerMenuCollapsed);
        $("owner-menu-toggle").setAttribute("aria-expanded", String(!ownerMenuCollapsed));
        return;
      }
      clearTimeout(ownerMenuTimer);
      setOwnerMenuOpen(!ownerMenuOpen);
    });
    document.querySelectorAll("[data-owner-tab]").forEach(button => button.addEventListener("click", () => action(() => {
      const tab = ownerTabs.find(tab => tab.id === button.dataset.ownerTab);
      if (tab?.children) {
        if (expandedOwnerTabs.has(tab.id)) expandedOwnerTabs.delete(tab.id);
        else expandedOwnerTabs.add(tab.id);
      }
      clearTimeout(ownerMenuTimer);
      ownerMenuOpen = false;
      openOwnerTab(button.dataset.ownerTab);
    })));
    document.querySelectorAll("[data-preview-live]").forEach(button => button.addEventListener("click", () => action(() => openOwnerTab(button.dataset.previewLive))));
    if (preview) {
      setupOwnerPreview();
      if (bookingEnabled && activeTab.id === "sales-reports") setupSalesReport();
      if (bookingEnabled && activeTab.id === "employees") config.barbers.forEach((staff, index) =>
        photoInput(`barber-photo-${staff.id}`, index === 0 ? "barberPhoto" : `barberPhoto:${staff.id}`));
      return;
    }
    if (bookingEnabled) {
      if (dashboardView === "appointments") { setupOwnerCalendar(); return; }
      setupAppointmentDetails();
      $("demo-time-off").addEventListener("click", showPreviewPopup);
    } else {
      document.querySelectorAll("[data-packed]").forEach(button => button.addEventListener("click", () => action(() => {
        const order = api.read(localStorage, config).orders.find(item => item.id === button.dataset.packed);
        const checklist = Array.from(document.querySelectorAll("[data-order-pack]")).filter(input => input.dataset.order === order.id);
        if (checklist.some(input => !input.checked)) {
          let note = button.parentElement.querySelector(".pack-warning");
          if (!note) { note = document.createElement("p"); note.className = "demo-error pack-warning"; note.setAttribute("role", "alert"); button.after(note); }
          note.textContent = "Check off each item in every box first, then tap Packed.";
          return;
        }
        const checked = [...new Set(checklist.map(input => input.dataset.orderPack))];
        const first = (order.boxes || api.shipBoxes(config, order))[0];
        api.savePacking(localStorage, config, order.id, { packedIds: checked, shippingAddress: order.shippingAddress,
          packedBoxIds: checklist.map(input => input.dataset.boxPack),
          shipment: { lbs: first.lbs, oz: first.oz, length: first.length, width: first.width, height: first.height }, prepareLabel: true });
        renderDashboard();
      })));
      document.querySelectorAll("[data-carrier]").forEach(select => select.addEventListener("change", () => {
        try { api.setCarrier(localStorage, config, select.dataset.carrier, select.value); renderDashboard(); }
        catch (failure) {
          select.value = api.read(localStorage, config).orders.find(order => order.id === select.dataset.carrier).carrier || "USPS";
          error(failure);
        }
      }));
      document.querySelectorAll("[data-shipped]").forEach(button => button.addEventListener("click", () => action(() => {
        api.printLabel(localStorage, config, button.dataset.shipped);
        api.markShipped(localStorage, config, button.dataset.shipped);
        renderDashboard();
      })));
      document.querySelectorAll("[data-print-label]").forEach(button => button.addEventListener("click", () => action(() => {
        api.printLabel(localStorage, config, button.dataset.printLabel);
        renderDashboard();
        const labels = Array.from(document.querySelectorAll(".shipping-label")).filter(label =>
          label.closest("[data-shipping-order]")?.dataset.shippingOrder === button.dataset.printLabel);
        if (!labels.length) throw new Error("No shipping labels are available to print for this order.");
        const printArea = document.createElement("div");
        printArea.id = "demo-print-area";
        labels.forEach(label => printArea.appendChild(label.cloneNode(true)));
        document.body.appendChild(printArea);
        const clearPrintTarget = () => {
          document.body.classList.remove("demo-print-label");
          printArea.remove();
          window.removeEventListener("afterprint", clearPrintTarget);
        };
        window.addEventListener("afterprint", clearPrintTarget);
        document.body.classList.add("demo-print-label");
        try { window.print(); }
        catch (failure) { clearPrintTarget(); throw failure; }
      })));
    }
  }
  // 11/22 (Tom): spreadsheet header colors, by what the column holds (money green, tips amber, people purple…)
  function headColor(label) {
    const text = String(label || "").toLowerCase();
    if (/ticket|order|#/.test(text)) return "#12355b";
    if (/date|day|time|due|period|repeat|recurring/.test(text)) return "#1f6fd1";
    if (/customer|guest|name/.test(text)) return "#0f766e";
    if (/barber|employee|staff|role|canceled by|acknowledged/.test(text)) return "#6d28d9";
    if (/service|product|expense|item|what/.test(text)) return "#334155";
    if (/tip/.test(text)) return "#b45309";
    if (/fee|status|paid/.test(text)) return "#be123c";
    if (/price|amount|total|revenue|income|net|gross|sales|spent|money/.test(text)) return "#15803d";
    return "#475569";
  }
  // ---- 11/22 (Tom): the full sample day + ticket numbers ----
  const TICKET_COLORS = { Finished: "#15803d", Started: "#b45309", "No-show": "#b91c1c", Canceled: "#6b7280" };
  // built around the visitor's own booking once they have one (a whole day of work around their spot, on their day)
  function sampleInfo() {
    if (!bookingEnabled) return null;
    const state = api.read(localStorage, config);
    const own = state.bookings.filter(item => !item.example && !item.manual).at(-1);
    // 11/23 (Tom): every sample can be worked — what the visitor did to it rides along
    return api.applySampleWork(api.sampleDay(config, new Date(), own && own.status !== "Canceled" ? own : null), state);
  }
  // 11/23 (Tom): the demo starts like his first day ever: a ticket only counts (money, Completed, Cancellations)
  // once he closes it out on the calendar
  const counted = item => Boolean(item && item.closedOut);
  function ownBooking(state) { return state.bookings.filter(item => !item.example && !item.manual).at(-1); }
  // every ticket the owner pages show: the sample day (+ yesterday's leftover) and the visitor's own booking
  function allTickets(state) {
    const sample = sampleInfo(), own = ownBooking(state);
    return [...(sample ? [sample.leftover, ...sample.tickets] : []), ...(own ? [own] : []), ...state.bookings.filter(item => item.manual)];
  }
  const ticketNo = item => {
    if (!item.sample && !item.manual) { const sample = sampleInfo(); if (sample && sample.anchored && sample.date === item.date) return `#${sample.ownNumber}`; }
    return item.number ? `#${item.number}` : "";
  };
  const ticketPrice = item => item.status === "Canceled" ? 0 : (item.priceCents ?? Math.round((config.services.find(service => service.id === item.serviceId)?.price || 0) * 100));
  const ticketListPrice = item => item.priceCents ?? Math.round((config.services.find(service => service.id === item.serviceId)?.price || 0) * 100);
  const serviceName = item => config.services.find(service => service.id === item.serviceId)?.name || item.serviceId;
  const staffName = item => config.barbers.find(staff => staff.id === item.staffId)?.name || item.staffId;
  function ticketStatus(item) {
    if (item.status === "Finished") return item.paidOnline ? "Paid online" : "Paid";
    if (item.status === "Started") return "In the chair";
    if (item.status === "No-show") return "No-show";
    if (item.status === "Canceled") return item.lateFeeCents ? "Late cancel" : "Canceled";
    if (item.leftover) return "Needs close-out";
    return item.paidOnline ? "Booked · paid online" : "Booked";
  }
  const ticketColor = item => item.leftover ? "#b91c1c" : TICKET_COLORS[item.status] || employeeColor(item.staffId);
  function isNewBooking(item) {
    return !item.example && !["Finished", "Canceled"].includes(item.status);
  }
  // 11/19 (Tom): the booking demo's dashboard reads like the real owner portal's Morning Brief —
  // 1 finish these first, 2 today's appointments, 3 done today & money
  function morningBrief(records, state, complete, price) {
    const step = (number, title, count = "") => `<h3 class="dash-step dash-step-${number}"><span class="dash-num">${number}</span>${title}${count ? `<span class="dash-count">${count}</span>` : ""}</h3>`;
    const sample = sampleInfo(), own = records[0];
    const day = sample ? sample.date : own.date;
    // 11/22 (Tom): the whole sample day, every stage, plus the visitor's own booking — follow the money to the end
    const dayTickets = allTickets(state).filter(item => !item.leftover && (item.date === day || item === own));
    const live = dayTickets.filter(item => item.status !== "Canceled");
    // 11/23 (Tom): starts at $0 — a ticket counts once it's closed out (Clear / Close out) on the calendar
    const earned = dayTickets.filter(counted).reduce((sum, item) => sum + (item.status === "Finished" ? ticketListPrice(item) + (item.tipCents || 0) : 0) + (item.lateFeeCents || 0), 0);
    const booked = live.filter(item => item.status !== "No-show").reduce((sum, item) => sum + ticketListPrice(item), 0);
    const remaining = dayTickets.filter(item => !item.status || item.status === "Scheduled" || item.status === "Started").length;
    const leftoverOpen = sample && !sample.leftover.closedOut;
    const todo = 1 + (leftoverOpen ? 1 : 0);
    const dayWords = new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    // 11/23 (Tom): Dashboard ▾ 1 · 2 · 3 opens just that part
    const only = /^dash-[123]$/.test(dashboardView) ? Number(dashboardView.slice(5)) : 0;
    const part = (number, html) => !only || only === number ? html : "";
    return `<div class="section-heading"><h2>Good morning. Here's your day, in order.</h2>${sample && !only ? `<p class="sample-day-note">Sample day: ${escape(dayWords)}. Every ticket below is a sample except yours (NEW). Work any of them in Appointments: START, tip, FINISH, or CLOSE OUT, and see where each one goes.</p>` : ""}</div>
      ${part(1, `${step(1, "Finish these first", `${todo} to do`)}${timeOffPanel()}${leftoverOpen ? closeoutPanel(sample.leftover) : ""}`)}
      ${part(2, `${step(2, "Today's appointments")}${schedulePanel(dayTickets, state)}`)}
      ${part(3, `${step(3, "Done today &amp; money")}
      <div class="cards"><div class="card"><span>Today's Appointments</span><strong>${live.length}</strong><small>${remaining} still to go</small></div>
      <div class="card"><span>Barbers Working</span><strong>${config.barbers.length}</strong><small>${config.barbers.length} scheduled today</small></div>
      <div class="card"><span>Earned Today</span><strong>${money(earned)}</strong><small>of ${money(booked)} booked</small></div></div>`)}
      ${sample && (!only || only === 2) ? stagesLegend() : ""}`;
  }
  function closeoutPanel(item) {
    return `<div class="panel dashboard-closeout-panel"><div class="panel-header"><h3>Needs Close-Out</h3></div><div class="panel-body">
      <button type="button" class="dashboard-closeout-item" data-calendar-booking="${escape(item.id)}"><strong>${ticketNo(item)} ${escape(item.name)}</strong>
      <span>${escape(serviceName(item))} &middot; yesterday, ${escape(api.timeLabel(item.time))} &middot; never marked done</span><span>Tap to see the ticket</span></button></div></div>`;
  }
  function stagesLegend() {
    return `<div class="ticket-legend" aria-label="What the colors mean">${[["#15803d", "Paid"], ["#b45309", "In the chair"], ["#2463eb", "Booked"],
      ["#b91c1c", "No-show / needs close-out"], ["#6b7280", "Canceled"]].map(([color, label]) => `<span><i style="background:${color}"></i>${label}</span>`).join("")}</div>`;
  }
  function schedulePanel(records, state) {
    return `<div class="panel"><div class="panel-header"><h3>Today's Appointments</h3></div><div class="panel-body">
      <div class="completed-owner-grid">${config.barbers.map(staff => `<section class="completed-barber-block${records.some(item => item.staffId === staff.id && isNewBooking(item)) ? " has-new-booking" : ""}" style="border-top-color:${employeeColor(staff.id)}">
      <div class="completed-barber-header"><div class="dashboard-barber-identity">${roundBarberPhoto(staff, state)}
      <button type="button" class="completed-barber-name compact-barber-name-btn">${escape(staff.name)}</button></div></div>
      <div class="completed-time-list">${records.filter(item => item.staffId === staff.id).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).map(item =>
        `<span class="ticket-chip"><button type="button" class="completed-time-btn ${item.status !== "Finished" ? "next-barber-appointment" : ""}${item.sample ? " sample-ticket-btn" : ""}" data-calendar-booking="${escape(item.id)}"
          ${item.sample ? `style="background:${ticketColor(item)} !important;border-color:${ticketColor(item)} !important"` : ""}
          title="${escape(ticketNo(item))} ${escape(item.name)} - ${escape(item.sample ? ticketStatus(item) : item.status || "Scheduled")}">${api.timeLabel(item.time)}<small>${escape(ticketNo(item))}</small></button>${isNewBooking(item) ? '<span class="new-booking-tag">NEW</span>' : ""}</span>`).join("")}</div></section>`).join("")}</div>
      </div></div>`;
  }
  function roundBarberPhoto(staff, state) {
    const field = config.barbers.indexOf(staff) === 0 ? "barberPhoto" : `barberPhoto:${staff.id}`;
    const src = staffPhotoSrc(field, state);
    return `<span class="dashboard-barber-photo">${src ? image(src, `${staff.name} barber photo`) :
      '<span class="dashboard-photo-silhouette" role="img" aria-label="Barber photo placeholder"></span>'}</span>`;
  }
  function timeOffPanel() {
    const friday = new Date();
    friday.setDate(friday.getDate() + ((5 - friday.getDay() + 7) % 7 || 7));
    const date = friday.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    return `<div class="panel dashboard-time-off-panel"><div class="panel-header"><h3>Time-Off Requests</h3></div>
      <div class="panel-body"><div class="dashboard-time-off-list"><button type="button" id="demo-time-off" class="dashboard-time-off-item">
      <strong>${escape(config.barbers[0].name)}</strong><span>Personal day &middot; ${escape(date)}</span><span>Pending</span></button></div></div></div>`;
  }
  function ownerCalendarPanel(state) {
    if (!ownerCalendarDate) {
      const own = state.bookings.filter(item => !item.example && !item.manual).at(-1);
      ownerCalendarDate = new Date(own.date + "T12:00:00");
    }
    if (!ownerCalendarAnchor) ownerCalendarAnchor = new Date(ownerCalendarDate);
    // 11/23 (Tom): one strip of days in a row from the day we're on — drag / swipe and the days slide by
    const weekStart = new Date(ownerCalendarDate), weekDays = STRIP_DAYS;
    const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const selectedStaff = config.barbers;
    const columns = Array.from({ length: weekDays }, (_, index) => {
      const day = new Date(weekStart);
      day.setDate(day.getDate() + index);
      return { date: dateKey(day), label: day.toLocaleDateString("en-US", { weekday: "long" }),
        shortDate: day.toLocaleDateString("en-US", { month: "short", day: "numeric" }), today: dateKey(day) === dateKey(new Date()) };
    });
    const latest = state.bookings.filter(item => !item.example && !item.manual).at(-1);
    const handEntered = state.bookings.filter(item => item.manual);
    const todayKey = dateKey(new Date()), openCache = {};
    const openFor = (staffId, date) => (openCache[staffId + date] ??= date < todayKey ? [] : api.openTimes(config, state, staffId, date));
    let grid = '<div class="owner-grid-heading">Time</div>' + columns.map(column =>
      `<div class="owner-grid-heading${column.today ? " is-today" : ""}"><div>${escape(column.label)}</div>${column.shortDate ? `<small>${escape(column.shortDate)}</small>` : ""}</div>`).join("");
    for (let minute = 9 * 60; minute < 17 * 60; minute += 30) {
      const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${minute % 60 ? "30" : "00"}`;
      grid += `<div class="owner-grid-time">${api.timeLabel(time)}</div>` + columns.map(column => {
        const bookings = [...(sampleInfo()?.tickets || []), sampleInfo()?.leftover, latest, ...handEntered].filter(Boolean).filter(item => !item.closedOut && item.date === column.date && item.time === time &&
          (employeeFilter === "all" || item.staffId === employeeFilter) && (!column.staff || item.staffId === column.staff.id));
        // an open time: tap it to put in an appointment by hand (walk-in or phone call)
        const openStaff = bookings.length ? [] : (column.staff ? [column.staff] : config.barbers.filter(staff => employeeFilter === "all" || staff.id === employeeFilter))
          .filter(staff => openFor(staff.id, column.date).includes(time));
        if (openStaff.length) return `<div class="owner-grid-slot"><button type="button" class="slot-add" data-add-date="${column.date}" data-add-time="${time}"
          data-add-staff="${escape(openStaff[0].id)}" aria-label="Open time ${api.timeLabel(time)}. Add an appointment">+ Add</button></div>`;
        return `<div class="owner-grid-slot">${bookings.map(item => `<div role="button" tabindex="0" class="month-appointment confirmed ${item.status === "Finished" ? "completed" : ""}${item.sample ? " sample-ticket" : " own-ticket"}${item.manual ? " hand-ticket" : ""}"
          style="background:${item.sample || ["Finished", "Started", "Canceled"].includes(item.status) ? ticketColor(item) : employeeColor(item.staffId)}"
          aria-label="${escape(item.name)} - ${escape(config.services.find(service => service.id === item.serviceId)?.name || item.serviceId)} - ${escape(item.status || "Scheduled")}. Open appointment details."
          data-calendar-booking="${escape(item.id)}">
          <div class="calendar-card-summary"><strong>${ticketNo(item) ? `<span class="ticket-no">${ticketNo(item)}</span> ` : ""}${escape(item.name)}</strong><span>${escape(config.services.find(service => service.id === item.serviceId)?.name || item.serviceId)}${item.status === "Started" ? " · In the chair" : ""}</span></div>
          ${config.barbers.length > 1 ? `<small class="calendar-card-barber">${escape(config.barbers.find(staff => staff.id === item.staffId)?.name || item.staffId)}</small>` : ""}
          ${item.sample ? sampleCardActions(item) : ["Finished", "Canceled"].includes(item.status) ? clearButton(item, "data-own-clear") : item.status !== "Canceled" ? `<div class="calendar-card-actions">
          <button type="button" class="cal-start${item.status === "Started" || item.status === "Finished" ? " is-done" : ""}" data-calendar-status="Started" data-id="${escape(item.id)}"${item.status === "Started" || item.status === "Finished" ? ' disabled title="Started"' : ""}>Start</button>
          <span class="calendar-tip-editor" data-calendar-tip="${escape(item.id)}"><input type="text" inputmode="numeric" maxlength="7" autocomplete="off"
            aria-label="Tip in whole dollars for ${escape(item.name)}" placeholder="$ tip" value="${item.tipCents ? "$" + Math.round(item.tipCents / 100) + ".00" : ""}"></span>
          <button type="button" class="cal-finish${item.status === "Finished" ? " is-done" : ""}" data-calendar-status="Finished" data-id="${escape(item.id)}"${item.status === "Started" ? "" : " disabled"}>${item.status === "Finished" ? "Done" : "Finish"}</button></div>` : ""}</div>`).join("")}</div>`;
      }).join("");
    }
    const end = new Date(weekStart);
    end.setDate(end.getDate() + weekDays - 1);
    const label = `${weekStart.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} - ${end.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}`;
    return `<section id="appointments" class="page active appointments-workspace"><div id="owner-calendar"><div class="appointments-topbar">
      <button type="button" id="close-appointments" class="close-appointments" aria-label="Back to Dashboard">&times;</button>
      <div class="appointments-title"><h2>Appointments</h2><p>Owner View &mdash; All Employees. Open any appointment to manage or cancel it.</p></div></div>
      <div class="month-toolbar"><div class="month-navigation">
      <button type="button" id="owner-previous" class="calendar-btn">&larr; Previous Day</button>
      <button type="button" id="owner-today" class="calendar-btn">Today</button>
      <button type="button" id="owner-next" class="calendar-btn">Next Day &rarr;</button>
      <button type="button" id="owner-view-toggle" class="calendar-btn" title="Back to the day you started on">Day View</button>
      </div><h1 class="calendar-month-title">${escape(label)}</h1><label class="calendar-filter">Employee:
      <select id="owner-employee"><option value="all">All Employees</option>${config.barbers.map(staff =>
        `<option value="${escape(staff.id)}" ${employeeFilter === staff.id ? "selected" : ""}>${escape(staff.name)}</option>`).join("")}</select></label></div>
      ${sampleInfo() ? stagesLegend() : ""}
      <div class="calendar-legend">${config.barbers.map(staff => `<span class="legend-item"><span class="legend-box" style="background:${employeeColor(staff.id)}"></span>${escape(staff.name)}</span>`).join("")}</div>
      <div class="month-calendar" data-swipe-prev="#owner-previous" data-swipe-next="#owner-next"><div class="calendar-top-scroll" id="demo-calendar-top"><div class="calendar-top-scroll-inner"></div></div>
      <div class="month-grid-scroll" tabindex="0" role="region" aria-label="Appointment calendar, scroll to browse">
      <div class="month-grid day-strip" style="grid-template-columns:var(--strip-time,90px) repeat(${columns.length},${STRIP_COLUMN}px);grid-template-rows:52px repeat(16,var(--strip-row,82px))">${grid}</div></div></div></div></section>`;
  }
  // ---- 11/23 (Tom): work every sample ticket, then see where it went ----
  const sampleStage = item => `<span class="ticket-stage">${escape(ticketStatus(item))}${item.status === "Finished" && item.tipCents ? ` · ${money(item.priceCents + item.tipCents)}` : item.lateFeeCents ? ` · ${money(item.lateFeeCents)} fee` : ""}</span>`;
  function sampleCardActions(item) {
    const id = escape(item.id);
    if (item.leftover && item.status === "Scheduled") return `<div class="calendar-card-actions sample-two">
      <button type="button" class="cal-finish" data-sample-action="finish" data-id="${id}">Paid</button><button type="button" class="cal-closeout" data-sample-action="noshow" data-id="${id}">No-show</button></div>`;
    if (item.status === "Scheduled" || item.status === "Started") {
      const started = item.status === "Started";
      return `<div class="calendar-card-actions">
        <button type="button" class="cal-start${started ? " is-done" : ""}" data-sample-action="start" data-id="${id}"${started ? ' disabled title="Started"' : ""}>Start</button>
        <span class="calendar-tip-editor" data-calendar-tip="${id}"><input type="text" inputmode="numeric" maxlength="7" autocomplete="off"
          aria-label="Tip in whole dollars for ${escape(item.name)}" placeholder="$ tip" value="${item.tipCents ? "$" + Math.round(item.tipCents / 100) + ".00" : ""}"></span>
        <button type="button" class="cal-finish" data-sample-action="finish" data-id="${id}"${started ? "" : " disabled"}>Finish</button></div>`;
    }
    // the status rides in the button so it fits the card on one line
    if (item.status === "Finished" && !item.closedOut) return clearButton(item, 'data-sample-action="closeout"');
    if ((item.status === "No-show" || item.status === "Canceled") && !item.closedOut) return `<div class="calendar-card-actions sample-one">
      <button type="button" class="cal-closeout" data-sample-action="closeout" data-id="${id}">${item.status === "No-show" ? "No-show · Close out" : item.lateFeeCents ? "Late cancel · Clear" : "Canceled · Clear"}</button></div>`;
    return sampleStage(item);
  }
  // one wide button with the status in it: "Paid $27.00 · Clear", "Canceled · Clear"
  function clearButton(item, attr) {
    const words = item.status === "Finished" ? `Paid ${money(ticketListPrice(item) + (item.tipCents || 0))} · Clear`
      : item.lateFeeCents ? "Late cancel · Clear" : "Canceled · Clear";
    return `<div class="calendar-card-actions sample-one"><button type="button" class="cal-closeout" ${attr} data-id="${escape(item.id)}">${words}</button></div>`;
  }
  // what happened to the ticket, and every place it shows up from here on
  function whereItWent(item, act) {
    const total = ticketListPrice(item) + (item.tipCents || 0), who = `${ticketNo(item)} ${item.name}`;
    const named = staffName(item), barber = /^(barber|stylist|staff)$/i.test(String(named).trim()) ? `the ${String(named).toLowerCase()}` : named;
    let title = "", steps = [], show = null;
    // 11/23 (Tom): short — two lines each
    if (act === "finish") {
      title = `✓ Paid: ${who} · ${money(total)}${item.tipCents ? ` (${money(item.tipCents)} tip)` : ""}`;
      steps = item.leftover ? ["Off the Dashboard's \"Finish these first.\"", `In Completed Appointments and Financials (${barber}'s pay).`]
        : ["The card turns green.", `Tap "Paid ${money(total)} · Clear" to close it out and put it in the books.`];
      show = item.leftover ? ["completed", "Completed Appointments"] : null;
    } else if (act === "noshow") {
      title = `No-show: ${who} (yesterday)`;
      steps = ["In Cancellations as a no-show.", "No money in."];
      show = ["cancellations", "Cancellations"];
    } else if (act === "closeout" && item.status === "Finished") {
      title = `Cleared: ${who} · ${money(total)}`;
      steps = ["Off the calendar.", `In Completed Appointments and Financials. "Earned Today" +${money(total)}.`];
      show = ["completed", "Completed Appointments"];
    } else if (act === "closeout" && item.status === "No-show") {
      title = `Closed out: ${who}, no-show`;
      steps = item.refundCents ? [`Paid online: refunded ${money(item.refundCents)}. The shop keeps the 20% (${money(item.lateFeeCents)}).`,
        `In Cancellations. "Earned Today" +${money(item.lateFeeCents)}.`] : ["In Cancellations as a no-show.", "No money in."];
      show = ["cancellations", "Cancellations"];
    } else if (act === "closeout") {
      title = `Cleared: ${who}, ${item.lateFeeCents ? "late cancel" : "canceled"}`;
      steps = item.lateFeeCents ? [`Canceled inside 24 hours: the shop keeps the 20% fee (${money(item.lateFeeCents)}).`, `In Cancellations. "Earned Today" +${money(item.lateFeeCents)}.`]
        : ["In Cancellations.", "No fee: they canceled more than 24 hours ahead."];
      show = ["cancellations", "Cancellations"];
    } else return;
    let dialog = document.getElementById("where-it-went");
    if (!dialog) { dialog = document.createElement("dialog"); dialog.id = "where-it-went"; dialog.className = "where-it-went"; document.body.appendChild(dialog); }
    dialog.innerHTML = `<h3>${escape(title)}</h3><p class="where-lead">${act === "finish" && !item.leftover ? "Next:" : "Where it went:"}</p><ol>${steps.map(step => `<li>${escape(step)}</li>`).join("")}</ol>
      <div class="where-actions">${show ? `<button type="button" class="where-show">SHOW ME ${escape(show[1]).toUpperCase()}</button>` : ""}<button type="button" class="where-keep">KEEP GOING</button></div>`;
    dialog.querySelector(".where-keep").addEventListener("click", () => dialog.close());
    dialog.querySelector(".where-show")?.addEventListener("click", () => { dialog.close(); action(() => openOwnerTab(show[0])); });
    dialog.showModal();
  }
  function workSampleTicket(id, act) {
    const tipBox = document.querySelector(`[data-calendar-tip="${CSS.escape(id)}"] input`);
    const ticket = api.workSample(localStorage, config, id, act, act === "finish" && tipBox ? tipBox.value : undefined);
    $("appointment-popup")?.classList.remove("open");
    if ($("appointment-popup")) $("appointment-popup").hidden = true;
    if (dashboardView === "appointments") renderKeepingPlace(); else renderDashboard();
    whereItWent(ticket, act);
  }
  function renderKeepingPlace() {
    const pageX = window.scrollX, pageY = window.scrollY;
    const grid = document.querySelector("#owner-calendar .month-grid-scroll");
    const gridTop = grid?.scrollTop || 0, gridLeft = grid?.scrollLeft || 0;
    renderDashboard();
    const fresh = document.querySelector("#owner-calendar .month-grid-scroll");
    if (fresh) { fresh.scrollTop = gridTop; fresh.scrollLeft = gridLeft; }
    window.scrollTo({ left: pageX, top: pageY, behavior: "instant" });
  }
  function setupOwnerCalendar() {
    $("close-appointments").addEventListener("click", () => action(() => { dashboardView = "dashboard"; renderDashboard(); }));
    // ← / → move the strip one day (a drag past either end of the strip does the same, day after day)
    [["owner-previous", -1], ["owner-next", 1]].forEach(([id, delta]) => $(id).addEventListener("click", () => action(() => {
      ownerCalendarDate.setDate(ownerCalendarDate.getDate() + delta);
      renderKeepingPlace();
    })));
    $("owner-today").addEventListener("click", () => action(() => { ownerCalendarDate = new Date(); ownerCalendarAnchor = new Date(); renderDashboard(); }));
    // DAY VIEW: back to the day it started on, first on the left, the other days lined up after it
    $("owner-view-toggle").addEventListener("click", () => action(() => {
      ownerCalendarDate = new Date(ownerCalendarAnchor || new Date()); renderDashboard();
    }));
    $("owner-employee").addEventListener("change", event => action(() => { employeeFilter = event.target.value; renderDashboard(); }));
    const scroller = document.querySelector("#owner-calendar .month-grid-scroll");
    const top = $("demo-calendar-top");
    const sync = () => { top.firstElementChild.style.width = scroller.scrollWidth + "px"; };
    // while a finger / mouse is dragging the days, the grid leads and the top bar only follows
    top.addEventListener("scroll", () => { if (!document.documentElement.classList.contains("bp-swipe-on")) scroller.scrollLeft = top.scrollLeft; });
    scroller.addEventListener("scroll", () => { top.scrollLeft = scroller.scrollLeft; });
    const observer = new ResizeObserver(() => {
      if (!scroller.isConnected) { observer.disconnect(); return; }
      sync();
    });
    ownerCalendarObserver = observer;
    observer.observe(scroller);
    sync();
    setupAppointmentDetails();
    document.querySelectorAll("[data-add-date]").forEach(button => button.addEventListener("click", () =>
      openAddAppointment(button.dataset.addDate, button.dataset.addTime, button.dataset.addStaff)));
    document.querySelectorAll("[data-own-clear]").forEach(button => button.addEventListener("click", event => {
      event.stopPropagation();
      action(() => {
        const booking = api.clearBooking(localStorage, config, button.dataset.id);
        renderKeepingPlace();
        whereItWent(booking, "closeout");
      });
    }));
    document.querySelectorAll("[data-sample-action]").forEach(button => button.addEventListener("click", event => {
      event.stopPropagation();
      action(() => workSampleTicket(button.dataset.id, button.dataset.sampleAction));
    }));
    document.querySelectorAll("[data-calendar-status]").forEach(button => button.addEventListener("click", event => {
      event.stopPropagation();
      action(() => {
        const booking = api.bookingStatus(localStorage, config, button.dataset.id, button.dataset.calendarStatus);
        renderKeepingPlace();
        if (booking.status === "Finished") whereItWent(booking, "finish"); // 11/23 (Tom): your own cut shows where it went too
      });
    }));
  }
  // 11/22 (Tom): tap an open time and the appointment box opens with the ticket number and date already in;
  // the barber types the time, customer, phone and the rest.
  function openAddAppointment(date, time, staffId) {
    const state = api.read(localStorage, config);
    const number = api.nextTicketNumber(config, state);
    const day = new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
    const staffChoices = config.barbers.filter(staff => api.openTimes(config, state, staff.id, date).length);
    const services = id => config.services.filter(service => (config.barbers.find(staff => staff.id === id)?.serviceIds || []).includes(service.id));
    const timeOptions = (id, pick) => api.openTimes(config, state, id, date).map(value =>
      `<option value="${value}" ${value === pick ? "selected" : ""}>${api.timeLabel(value)}</option>`).join("");
    const serviceOptions = id => `<option value="">Pick a service</option>` + services(id).map(service =>
      `<option value="${escape(service.id)}">${escape(service.name)} - ${money(Math.round(Number(service.price || 0) * 100))}</option>`).join("");
    $("appointment-popup-title").textContent = "New Appointment";
    $("appointment-popup-content").innerHTML = `<form id="add-appointment-form" class="add-appointment-form" novalidate>
      <div class="appointment-detail-grid">
        <div class="appointment-detail"><label>Ticket</label><strong>#${number}</strong></div>
        <div class="appointment-detail"><label>Date</label><strong>${escape(day)}</strong></div></div>
      <div class="add-appointment-fields">
        <div class="appointment-form-group"><label for="add-time">Time</label><select id="add-time" required>${timeOptions(staffId, time)}</select></div>
        ${config.barbers.length > 1 ? `<div class="appointment-form-group"><label for="add-staff">Barber</label><select id="add-staff" required>${staffChoices.map(staff =>
          `<option value="${escape(staff.id)}" ${staff.id === staffId ? "selected" : ""}>${escape(staff.name)}</option>`).join("")}</select></div>` : ""}
        <div class="appointment-form-group"><label for="add-service">Service</label><select id="add-service" required>${serviceOptions(staffId)}</select></div>
        <div class="appointment-form-group"><label for="add-name">Customer name</label><input id="add-name" type="text" maxlength="80" autocomplete="off" required></div>
        <div class="appointment-form-group"><label for="add-phone">Customer phone</label><input id="add-phone" type="tel" inputmode="tel" maxlength="14" autocomplete="off" placeholder="207-555-0100" required></div>
        <div class="appointment-form-group"><label for="add-email">Email (optional)</label><input id="add-email" type="email" maxlength="120" autocomplete="off"></div>
        <div class="appointment-form-group add-wide"><label for="add-notes">Notes (optional)</label><input id="add-notes" type="text" maxlength="300" autocomplete="off" placeholder="Walk-in, called in, wants a fade..."></div>
        <label class="add-text-ok add-wide"><input id="add-text-ok" type="checkbox"> Customer said OK to text reminders</label></div>
      <p class="appointment-tip-error" id="add-appointment-error" role="alert"></p>
      <div class="modal-actions"><button type="submit" class="modal-action-btn">Save Appointment</button>
      <button type="button" class="modal-action-btn cancel-btn" id="add-appointment-cancel">Cancel</button></div></form>`;
    const popup = $("appointment-popup");
    popup.hidden = false; popup.classList.add("open");
    const staffSelect = $("add-staff"), pickedStaff = () => staffSelect ? staffSelect.value : staffId;
    staffSelect?.addEventListener("change", () => {
      const keep = $("add-time").value;
      $("add-time").innerHTML = timeOptions(pickedStaff(), keep);
      $("add-service").innerHTML = serviceOptions(pickedStaff());
    });
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) $("add-name").focus(); /* 11/25 (Tom): on phones the keyboard waits until they tap a box */
    $("add-appointment-cancel").addEventListener("click", () => $("close-appointment").click());
    $("add-appointment-form").addEventListener("submit", event => {
      event.preventDefault();
      try {
        api.addAppointment(localStorage, config, { date, time: $("add-time").value, staffId: pickedStaff(), serviceId: $("add-service").value,
          name: $("add-name").value, phone: $("add-phone").value, email: $("add-email").value, notes: $("add-notes").value, textOk: $("add-text-ok").checked });
        popup.hidden = true; popup.classList.remove("open");
        renderKeepingPlace();
      } catch (failure) { $("add-appointment-error").textContent = failure.message; }
    });
  }
  function appointmentDialog() {
    return `<div class="appointment-modal" id="appointment-popup" role="dialog" aria-modal="true" aria-labelledby="appointment-popup-title" hidden>
      <div class="appointment-modal-box"><div class="appointment-modal-header"><h2 id="appointment-popup-title">Appointment Details</h2>
      <button type="button" class="modal-close" id="close-appointment" aria-label="Close appointment">&times;</button></div>
      <div id="appointment-popup-content"></div></div></div>`;
  }
  function setupAppointmentDetails() {
    document.querySelectorAll(".calendar-tip-editor[data-calendar-tip]").forEach(editor => {
      // 11/23 (Tom): no ✓ — type the tip, then Enter or FINISH moves on (leaving the box saves it too)
      const id = editor.dataset.calendarTip, input = editor.querySelector("input");
      ["click", "keydown", "pointerdown", "mousedown", "touchstart"].forEach(type => editor.addEventListener(type, inner => inner.stopPropagation()));
      input.addEventListener("input", () => {
        let digits = input.value.split(".")[0].replace(/\D/g, "").replace(/^0+/, "").slice(0, 3);
        if (Number(digits) > 100) digits = "100";
        input.value = digits ? "$" + digits + ".00" : "";
        input.setSelectionRange(digits.length + (digits ? 1 : 0), digits.length + (digits ? 1 : 0));
      });
      input.addEventListener("focus", () => setTimeout(() => {
        const end = input.value.split(".")[0].length;
        input.setSelectionRange(end, end);
      }, 0));
      const save = () => {
        try {
          const saved = id.startsWith("SAMPLE-") ? api.workSample(localStorage, config, id, "tip", input.value) : api.setTip(localStorage, config, id, input.value);
          input.value = saved.tipCents ? "$" + Math.round(saved.tipCents / 100) + ".00" : "";
          editor.classList.add("saved");
          setTimeout(() => editor.classList.remove("saved"), 900);
        } catch (failure) { input.setCustomValidity(failure.message); input.reportValidity(); input.setCustomValidity(""); }
      };
      input.addEventListener("keydown", key => { if (key.key === "Enter") { key.preventDefault(); save(); input.blur(); } });
      input.addEventListener("change", save);
    });
    document.querySelectorAll("[data-calendar-booking]").forEach(button => button.addEventListener("click", () => action(() => {
      const booking = allTickets(api.read(localStorage, config)).find(item => item.id === button.dataset.calendarBooking) ||
        api.read(localStorage, config).bookings.find(item => item.id === button.dataset.calendarBooking);
      if (!booking) throw new Error("This demo appointment was not found.");
      $("appointment-popup-title").textContent = "Appointment Details";
      if (booking.sample) {
        // sample tickets: look, don't touch
        const rows = [["Ticket", ticketNo(booking)], ["Date", booking.date], ["Time", api.timeLabel(booking.time)], ["Customer", booking.name],
          ["Employee", staffName(booking)], ["Service", serviceName(booking)], ["Status", ticketStatus(booking)],
          ["Price", money(ticketListPrice(booking))], ["Tip", money(booking.tipCents || 0)],
          ...(booking.lateFeeCents ? [["Late-cancel fee (20%)", money(booking.lateFeeCents)]] : []),
          ["Total", money(booking.status === "Finished" ? booking.priceCents + (booking.tipCents || 0) : booking.lateFeeCents || 0)]];
        const id = escape(booking.id), btn = (act, label) => `<button type="button" class="modal-action-btn" data-sample-action="${act}" data-id="${id}">${label}</button>`;
        const acts = booking.leftover && booking.status === "Scheduled" && !booking.closedOut ? btn("finish", "Paid") + btn("noshow", "No-show")
          : booking.status === "Scheduled" ? btn("start", "Start") : booking.status === "Started" ? btn("finish", "Finish")
          : ["No-show", "Canceled"].includes(booking.status) && !booking.closedOut ? btn("closeout", booking.status === "No-show" ? "Close out" : "Clear") : "";
        $("appointment-popup-content").innerHTML = `<p class="sample-ticket-note">Sample ticket: work it and see where it goes.${booking.status === "Scheduled" || booking.status === "Started" ? " Put the tip in the $ box on the calendar card." : ""}</p>
          <div class="appointment-detail-grid">${rows.map(([label, value]) => `<div class="appointment-detail"><label>${label}</label><strong>${escape(value)}</strong></div>`).join("")}</div>
          ${acts ? `<div class="modal-actions">${acts}</div>` : ""}`;
        $("appointment-popup-content").querySelectorAll("[data-sample-action]").forEach(button => button.addEventListener("click", () =>
          action(() => workSampleTicket(button.dataset.id, button.dataset.sampleAction))));
        const popup = $("appointment-popup");
        popup.hidden = false; popup.classList.add("open");
        $("close-appointment").focus();
        return;
      }
      const price = config.services.find(service => service.id === booking.serviceId)?.price || 0;
      const details = [...(booking.number ? [["Ticket", ticketNo(booking)]] : []), ["Date", booking.date], ["Time", api.timeLabel(booking.time)], ["Customer", booking.name],
        ["Customer Phone", booking.phone || ""], ["Customer Email", booking.email || ""],
        ["Employee", config.barbers.find(staff => staff.id === booking.staffId)?.name || booking.staffId],
        ["Service", config.services.find(service => service.id === booking.serviceId)?.name || booking.serviceId], ["Status", booking.status || "Scheduled"],
        ...(booking.manual ? [["Booked", "By hand at the shop"], ...(booking.notes ? [["Notes", booking.notes]] : []), ["Text reminders", booking.textOk ? "Yes" : "No"]] : [])];
      $("appointment-popup-content").innerHTML = `<div class="appointment-detail-grid">${details.map(([label, value]) =>
        `<div class="appointment-detail"><label>${label}</label><strong>${escape(value)}</strong></div>`).join("")}</div>
        <div class="appointment-form-group"><label>Service Price</label><input type="text" value="${money(price * 100)}" readonly></div>
        <div class="appointment-form-group appointment-tip"><label for="appointment-tip">Tip Amount</label>
          <div class="appointment-tip-row"><input type="text" id="appointment-tip" inputmode="decimal" autocomplete="off" placeholder="0.00"
            value="${booking.tipCents ? (booking.tipCents / 100).toFixed(2) : ""}" ${booking.status === "Canceled" ? "disabled" : ""}>
          <button type="button" class="modal-action-btn" id="save-tip" ${booking.status === "Canceled" ? "disabled" : ""}>Save tip</button></div>
          <p class="appointment-tip-total" id="appointment-tip-total">Total: ${money(price * 100 + (booking.tipCents || 0))}${booking.tipCents ? ` (tip ${money(booking.tipCents)})` : ""}</p>
          <p class="appointment-tip-error" id="appointment-tip-error" role="alert"></p></div>
        <div class="modal-actions"><button type="button" class="modal-action-btn" data-booking-status="Started" ${booking.status && booking.status !== "Scheduled" ? "disabled" : ""}>Start</button>
        <button type="button" class="modal-action-btn" id="completeAppointment" data-booking-status="Finished" ${booking.status !== "Started" ? "disabled" : ""}>Finish</button>
        <button type="button" class="modal-action-btn cancel-btn" data-booking-status="Canceled" ${["Finished", "Canceled"].includes(booking.status) ? "disabled" : ""}>Cancel Appointment</button></div>`;
      const popup = $("appointment-popup");
      popup.hidden = false; popup.classList.add("open");
      $("close-appointment").focus();
      const saveTip = () => {
        try {
          const saved = api.setTip(localStorage, config, booking.id, $("appointment-tip").value);
          $("appointment-tip").value = saved.tipCents ? (saved.tipCents / 100).toFixed(2) : "";
          $("appointment-tip-total").textContent = `Total: ${money(price * 100 + (saved.tipCents || 0))}${saved.tipCents ? ` (tip ${money(saved.tipCents)})` : ""}`;
          $("appointment-tip-error").textContent = "";
          const blockTip = document.querySelector(`[data-calendar-tip="${booking.id}"] input`);
          if (blockTip) blockTip.value = saved.tipCents ? "$" + Math.round(saved.tipCents / 100) + ".00" : "";
          return true;
        } catch (failure) { $("appointment-tip-error").textContent = failure.message; return false; }
      };
      $("save-tip")?.addEventListener("click", saveTip);
      $("appointment-tip")?.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); saveTip(); } });
      document.querySelectorAll("[data-booking-status]").forEach(control => control.addEventListener("click", () => action(() => {
        if (control.dataset.bookingStatus === "Finished" && $("appointment-tip").value.trim() && !saveTip()) return;
        api.bookingStatus(localStorage, config, booking.id, control.dataset.bookingStatus); renderKeepingPlace();
      })));
      document.querySelectorAll('[data-calendar-booking][role="button"]').forEach(card => card.addEventListener("keydown", event => {
        if (event.target === card && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault(); card.click();
        }
      }));
    })));
    $("close-appointment").addEventListener("click", () => {
      $("appointment-popup").hidden = true; $("appointment-popup").classList.remove("open");
    });
    $("appointment-popup").addEventListener("keydown", event => {
      if (event.key === "Escape") $("close-appointment").click();
      if (event.key === "Tab") {
        const controls = Array.from($("appointment-popup").querySelectorAll("button:not(:disabled),input,select")).filter(el => !el.hidden);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
  }
  function shipBox(order) {
    return api.shipBox(config, order);
  }
  function orderNumber(order) {
    if (!order) return "";
    if (order.example) return 1009;
    const own = api.read(localStorage, config).orders.filter(item => !item.example);
    const index = own.findIndex(item => item.id === order.id);
    return 1010 + Math.max(0, index);
  }
  function sampleOrders() {
    const names = ["Riley Grant", "Casey Moore", "Drew Palmer", "Avery Lane", "Quinn Harper", "Jordan Blake", "Parker Hayes", "Sydney Ward", "Logan Pierce"];
    const statuses = ["Delivered", "Delivered", "Picked up", "Delivered", "Shipped", "Delivered", "Picked up", "Shipped", "Delivered"];
    const products = config.products.filter(product => product.priceCents);
    return names.map((name, index) => {
      const product = products[index % products.length], quantity = 1 + (index % 3 === 0 ? 1 : 0);
      const day = new Date(); day.setDate(day.getDate() - (13 - index));
      return { number: 1001 + index, name, status: statuses[index], item: product.name, quantity,
        totalCents: Math.round(product.priceCents * quantity * 1.055),
        date: day.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        method: statuses[index] === "Picked up" ? "Pickup at the shop" : "Shipped (USPS)" };
    });
  }
  function orderLookupPanel(own) {
    const ownNumber = orderNumber(own);
    const options = [...(own ? [{ number: ownNumber, label: `#${ownNumber} · ${own.name} · ${own.status || "New"} (yours)` }] : []),
      ...sampleOrders().reverse().map(order => ({ number: order.number, label: `#${order.number} · ${order.name} · ${order.status}` }))];
    if (!selectedOrderNumber || !options.some(option => option.number === selectedOrderNumber)) selectedOrderNumber = ownNumber || options[0]?.number;
    return `<div class="panel order-lookup"><div class="panel-header"><h3>Orders</h3></div><div class="panel-body">
      <p class="order-lookup-label" id="order-lookup-label">Order number</p>
      <button type="button" id="order-lookup" class="order-lookup-toggle" aria-expanded="${orderListOpen}" aria-controls="order-lookup-list" aria-labelledby="order-lookup-label order-lookup">
        <span>${escape(options.find(option => option.number === selectedOrderNumber)?.label || "Choose an order")}</span><span class="order-lookup-caret" aria-hidden="true">${orderListOpen ? "&#9652;" : "&#9662;"}</span></button>
      <div class="order-lookup-list" id="order-lookup-list" role="listbox" aria-labelledby="order-lookup-label" ${orderListOpen ? "" : "hidden"}>${options.map(option =>
        `<button type="button" role="option" class="order-lookup-option${option.number === selectedOrderNumber ? " selected" : ""}" aria-selected="${option.number === selectedOrderNumber}" data-order-number="${option.number}">${escape(option.label)}</button>`).join("")}</div>
      </div></div>`;
  }
  function sampleOrderPanel(number) {
    const order = sampleOrders().find(item => item.number === number);
    if (!order) return "";
    return `<article class="panel sample-order"><div class="panel-header"><h3>Order #${order.number} &middot; ${money(order.totalCents)}</h3>
      <span class="status">${escape(order.status)}</span></div><div class="panel-body">
      <p><strong>Customer:</strong> ${escape(order.name)}</p>
      <p><strong>Ordered:</strong> ${escape(order.date)}</p>
      <p><strong>Items:</strong> ${escape(order.item)} &times; ${order.quantity}</p>
      <p><strong>How it went out:</strong> ${escape(order.method)}</p>
      <p class="sample-order-note">Sample past order. Your real portal keeps every order here.</p></div></article>`;
  }
  function ordersPanel(records, state) {
    const packing = records.filter(order => !["Packed", "Shipped", "Ready for pickup"].includes(order.status));
    if (!packing.length) return `<div class="panel"><div class="panel-header"><h3>Orders</h3></div><div class="panel-body">
      <p>Nothing to pack right now. Packed orders move to the Shipping section.</p></div></div>`;
    return packing.map(order => `<article class="panel owner-order" id="pack-order-${escape(order.id)}"><div class="panel-header"><h3>Order #${orderNumber(order)} to pack &middot; ${money(order.totalCents)}</h3>
      <span class="status">${escape(order.status || "New")}</span></div><div class="panel-body">
      ${!order.example ? "<p>Your demo order</p>" : ""}
      <p>${api.isPickup(order) ? "Free pickup" : "Ship"}</p>
      <h3>Ships in ${shipBox(order).boxes} box${shipBox(order).boxes === 1 ? "" : "es"}</h3>
      <h3>Packing checklist</h3>
      ${(order.boxes || api.shipBoxes(config, order)).map((box, index, boxes) => `<section class="ship-box">
        <h3>Box ${index + 1} of ${boxes.length}</h3>
        ${box.items.map(item => {
        const product = config.products.find(product => product.id === item.id);
        if (!product) throw new Error("An earlier demo order contains a retired product. Place a new order to preview packing.");
        return `<label class="packing-item"><input type="checkbox" data-order="${escape(order.id)}" data-order-pack="${escape(item.id)}"
          data-box-pack="${index}:${escape(item.id)}"
          ${(order.packedBoxIds || (boxes.length === 1 ? (order.packedIds || []).map(id => `0:${id}`) : [])).includes(`${index}:${item.id}`) ? "checked" : ""}
          ${["Packed", "Shipped", "Ready for pickup"].includes(order.status) ? "disabled" : ""}>
          <span>${escape(item.name)} &times; ${item.quantity}</span></label>`;
        }).join("")}</section>`).join("")}
      <button type="button" class="action-btn packed-btn" data-packed="${escape(order.id)}" ${["Packed", "Shipped", "Ready for pickup"].includes(order.status) ? "disabled" : ""}>Packed</button>
      </div></article>`).join("");
  }
  function shippingPanel(records, state) {
    const ready = records.filter(order => ["Packed", "Shipped", "Ready for pickup"].includes(order.status));
    if (!ready.length) return "";
    return `<div class="panel owner-shipping"><div class="panel-header"><h3>Shipping</h3></div><div class="panel-body">
      ${ready.map(order => `<section class="ship-order"><h3>Order #${orderNumber(order)} &middot; ${escape(order.name)}</h3>
        <p class="address">${escape(api.shippingTo(order))}</p>
        ${api.isPickup(order) ? "<p>Ready for pickup at the shop.</p>" : shippingLabel(order)}
        </section>`).join("")}</div></div>`;
  }
  function labelBarcode(order, label, index) {
    const code = label.tracking || order.trackingNumbers?.[index] ||
      ("DEMO" + String(order.id).replace(/[^A-Za-z0-9]/g, "").slice(-8).toUpperCase() + "B" + (index + 1));
    if (!globalThis.DemoBarcode) return "";
    return `<div class="label-barcode-wrap">${globalThis.DemoBarcode.svg(code)}<p class="label-barcode-text">${escape(code)}</p></div>`;
  }
  function shippingLabel(order) {
    if (api.isPickup(order) || !order.label) return "";
    const labels = order.labels?.length ? order.labels : [order.label];
    return `<div class="shipping-order-labels" data-shipping-order="${escape(order.id)}">${labels.map((label, index) => `<div class="shipping-label"><div class="shipping-label-content"><h3>${order.status === "Shipped" ? "SHIPPED" : "Shipping label"} &middot; DEMO</h3>
      <p><strong>Order #${orderNumber(order)} &middot; Box ${index + 1} of ${labels.length}</strong></p>
      ${labelBarcode(order, label, index)}
      <div class="label-address"><strong>FROM:</strong><p class="address">${escape(label.from)}</p></div>
      <div class="label-address"><strong>TO:</strong><p class="address">${escape(label.to)}</p></div>
      <p><strong>Package:</strong> ${label.lbs} lb ${label.oz} oz &middot; ${label.length} x ${label.width} x ${label.height} in</p>
      ${order.status === "Shipped" ? `<p>Carrier: ${escape(order.carrier || label.carrier || "USPS")}</p>
        <p class="tracking">Tracking: ${escape(label.tracking || order.tracking)} (demo)</p>` :
        `<label>Carrier<select data-carrier="${escape(order.id)}">${["USPS", "UPS", "FedEx"].map(carrier =>
          `<option ${carrier === (order.carrier || label.carrier || "USPS") ? "selected" : ""}>${carrier}</option>`).join("")}</select></label>
        `}
      <p>Demo label only. No postage purchased or carrier contacted.</p></div></div>`).join("")}<div class="shipping-label-actions"><button type="button" class="action-btn packed-btn" data-print-label="${escape(order.id)}">Print Label</button>
      ${order.status === "Shipped" ? "" : `<button type="button" class="action-btn packed-btn" data-shipped="${escape(order.id)}">Shipped</button>`}</div></div>`;
  }
  try {
    visitor = api.lead(sessionStorage);
    api.personalize(config, visitor);
    renderShell();
    if (ADS_ENABLED && pageName === "home") {
      window.addEventListener("resize", resizeAds);
      if (document.readyState === "complete") startAdLayout();
      else window.addEventListener("load", startAdLayout, { once: true });
    }
    api.read(localStorage, config);
    if (storeEnabled && pageName === "home") api.resetStoreVisit(localStorage, config);
    if (pageName !== "home" && !storeEnabled) throw new Error("This tier has no storefront.");
    if (pageName === "orders") { dashboardOpen = true; renderDashboard(); }
    else if (pageName === "cart") renderCart();
    else if (pageName === "checkout") renderCheckout();
    else renderHome();
    updateCartLink();
    window.addEventListener("pageshow", event => {
      if (!storeEnabled || pageName !== "home") return;
      // History navigation can restore form values after pageshow.
      requestAnimationFrame(() => action(() => {
        if (event.persisted) {
          api.resetStoreVisit(localStorage, config);
          dashboardOpen = false;
          renderShell(); renderHome();
        } else {
          const state = api.read(localStorage, config);
          document.querySelectorAll("[data-qty]").forEach(select => {
            select.value = String(state.cart.find(item => item.id === select.dataset.qty)?.quantity || 0);
          });
          updateOrderTotals(state);
        }
        updateCartLink();
      }));
    });
    window.addEventListener("storage", event => {
      if (event.key === api.key(config) || event.key === null) action(() => {
        if (dashboardOpen) renderDashboard();
        else if (pageName === "cart") renderCart();
        else if (pageName === "checkout") renderCheckout();
        else if (bookingEnabled) { renderCalendar(); refreshTimes(); }
        else if (storeEnabled) renderHome();
        updateCartLink();
      });
    });
  } catch (failure) {
    if ($("demo-error")) error(failure);
    else { app.textContent = "Demo failed to load: " + failure.message; console.error(failure); }
  }
})();
// 11/23 (Tom): ENGINE — drag (mouse) or swipe (finger) any calendar side to side to change the day, week or month.
// Any box with data-swipe-prev / data-swipe-next (the CSS selectors of its ← / → buttons) gets it, on every industry.
// The calendar follows your finger; let go far enough and its arrow button does the change. Arrows, Today and tapping a day still work.
// The PAGE never slides sideways: only the calendar box moves, clipped inside its parent, and only while it is being dragged.
// A calendar that scrolls sideways inside its box scrolls first; at its edge the drag turns into the day/week change.
(function installSwipeDays() {
  if (typeof window === "undefined" || typeof document === "undefined" || window.__bpSwipeDays) return;
  window.__bpSwipeDays = true;
  const style = document.createElement("style");
  style.textContent = "[data-swipe-prev]{touch-action:pan-y pinch-zoom;}" +
    "[data-swipe-prev].bp-swiping{user-select:none;-webkit-user-select:none;cursor:grabbing;}" +
    ".bp-swipe-clip{overflow-x:clip !important;}" +
    "html.bp-swipe-on,html.bp-swipe-on body{overscroll-behavior-x:none;}"; // a swipe never turns into the browser's Back
  (document.head || document.documentElement).appendChild(style);
  const SKIP = "input, select, textarea, [contenteditable], .no-swipe";
  let drag = null, blockClickUntil = 0;
  const arrow = (root, prev) => {
    const selector = prev ? root.dataset.swipePrev : root.dataset.swipeNext;
    const button = selector && document.querySelector(selector);
    return button && !button.disabled && !button.hidden && button.getClientRects().length ? button : null;
  };
  // the box under the finger that scrolls sideways (the week grid on a phone), if any
  function scrollerFor(target, root) {
    for (let el = target; el; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return el;
      if (el === root) break;
    }
    return null;
  }
  function slide(el, x, after) {
    let finished = false;
    const end = () => {
      if (finished) return;
      finished = true;
      el.style.transition = "";
      if (!x) el.style.transform = "";
      if (after) after();
    };
    el.style.transition = "transform 160ms ease-out";
    el.style.transform = x ? `translateX(${x}px)` : "";
    el.addEventListener("transitionend", end, { once: true });
    setTimeout(end, 230);
  }
  const clip = (el, on) => { if (el && el.parentElement) el.parentElement.classList.toggle("bp-swipe-clip", on); };
  document.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || !event.target.closest) return;
    const root = event.target.closest("[data-swipe-prev]");
    if (!root || event.target.closest(SKIP)) return;
    drag = { root, id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, on: false, over: 0,
      scroller: scrollerFor(event.target, root) };
  }, true);
  document.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { drag = null; return; } // up/down = normal page scroll
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      drag.on = true;
      drag.lastX = event.clientX;
      drag.root.classList.add("bp-swiping");
      document.documentElement.classList.add("bp-swipe-on");
      clip(drag.root, true);
      try { drag.root.setPointerCapture(drag.id); } catch (error) { /* the finger is still tracked on the page */ }
      if (window.getSelection) window.getSelection().removeAllRanges();
    }
    event.preventDefault();
    let move = event.clientX - drag.lastX;
    drag.lastX = event.clientX;
    if (drag.over) {
      const next = drag.over + move;
      if (next === 0 || Math.sign(next) === Math.sign(drag.over)) { drag.over = next; move = 0; } else { drag.over = 0; move = next; }
    }
    if (move && drag.scroller) {
      const max = drag.scroller.scrollWidth - drag.scroller.clientWidth;
      const want = drag.scroller.scrollLeft - move;
      const set = Math.max(0, Math.min(max, want));
      drag.scroller.scrollLeft = set;
      move = set - want; // what's left past the edge: + = finger going right (back), - = going left (ahead)
    }
    drag.over += move;
    const shown = arrow(drag.root, drag.over > 0) ? drag.over : drag.over * 0.25; // no day that way: it only gives a little
    drag.root.style.transform = drag.over ? `translateX(${shown}px)` : "";
  }, { capture: true, passive: false });
  function finish(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const done = drag;
    drag = null;
    if (!done.on) return;
    blockClickUntil = Date.now() + 350; // letting go over a day or button doesn't also tap it
    done.root.classList.remove("bp-swiping");
    document.documentElement.classList.remove("bp-swipe-on");
    const width = done.root.getBoundingClientRect().width || 300;
    const button = event.type === "pointerup" && Math.abs(done.over) > Math.min(90, width * 0.2) ? arrow(done.root, done.over > 0) : null;
    if (!button) { slide(done.root, 0, () => clip(done.root, false)); return; }
    const sign = done.over > 0 ? 1 : -1;
    slide(done.root, sign * width, () => {
      done.root.style.transition = "none";
      done.root.style.transform = "";
      clip(done.root, false);
      blockClickUntil = 0;
      button.click();
      // the new day/week slides in from the other side (the page may have drawn a fresh calendar box)
      const fresh = done.root.isConnected ? done.root : document.querySelector(`[data-swipe-prev="${done.root.dataset.swipePrev}"]`);
      if (!fresh) return;
      clip(fresh, true);
      fresh.style.transition = "none";
      fresh.style.transform = `translateX(${-sign * Math.min(width * 0.35, 120)}px)`;
      fresh.getBoundingClientRect();
      slide(fresh, 0, () => clip(fresh, false));
    });
  }
  // the finger's sideways move belongs to the calendar, not the browser (no Back/Forward page swipe)
  document.addEventListener("touchmove", event => { if (drag && drag.on && event.cancelable) event.preventDefault(); }, { capture: true, passive: false });
  document.addEventListener("pointerup", finish, true);
  document.addEventListener("pointercancel", finish, true);
  document.addEventListener("click", event => {
    if (Date.now() >= blockClickUntil) return;
    blockClickUntil = 0;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  document.addEventListener("dragstart", event => {
    if (event.target.closest && event.target.closest("[data-swipe-prev]")) event.preventDefault();
  }, true);
})();
