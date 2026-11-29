(() => {
  "use strict";

  if (location.origin !== "https://chat.zalo.me") return;

  const panelId = "zalo-thanh-vien-extension";
  const existing = document.getElementById(panelId);
  if (existing) {
    existing.dispatchEvent(new Event("toggle-panel"));
    return;
  }

  const listSelector = '#member-group[data-id="div_MemList_MemList"]';
  const rowSelector = '[data-id="div_MemList_MemItem"]';
  const chatSelector = '[data-id="btn_UserProfile_SendMsg"]';
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const read = (node) => node?.textContent?.trim() || "";
  const normalize = (value) => value.toLocaleLowerCase("vi")
    .normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/\s+/g, " ").trim();
  const visible = (node) => node?.checkVisibility({
    checkOpacity: true, checkVisibilityCSS: true
  }) && node.getBoundingClientRect().height > 0;

  const host = document.createElement("div");
  host.id = panelId;
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; position: fixed; inset: auto auto 16px 16px;
        z-index: 2147483646; font: 14px/1.45 system-ui, sans-serif;
        color: #192b30; color-scheme: light; }
      :host([hidden]), [hidden] { display: none !important; }
      *, *::before, *::after { box-sizing: border-box; }
      .panel { --accent: #005c50; --muted: #4a6265; --line: #d9e4e2;
        width: min(392px, calc(100vw - 32px)); background: #fff;
        border: 1px solid var(--line); border-radius: 16px;
        box-shadow: 0 14px 42px #102b362e; overflow: hidden; }
      header { display: flex; align-items: flex-start; justify-content: space-between;
        gap: 12px; padding: 17px 16px 15px; background: #e4f3ee;
        border-bottom: 1px solid var(--line); }
      h2 { margin: 0; font-size: 19px; line-height: 1.25; letter-spacing: -.025em; }
      #group { margin: 4px 0 0; font-size: 13px; color: var(--muted);
        overflow-wrap: anywhere; }
      .body { padding: 14px 16px 0; }
      .actions { display: flex; align-items: center; gap: 8px; }
      [role="status"] { margin: 0 0 10px; color: var(--muted); font-size: 13px; }
      input { width: 100%; min-width: 0; padding: 9px 10px; background: #fff;
        border: 1px solid #a5bcb8; border-radius: 7px; }
      input, button { font: inherit; color: inherit; }
      button { min-height: 36px; padding: 6px 10px; border: 1px solid transparent;
        border-radius: 7px; cursor: pointer; font-weight: 650; white-space: nowrap; }
      button:disabled { opacity: .55; cursor: wait; }
      button:hover:not(:disabled) { filter: brightness(.93); }
      :focus-visible { outline: 2px solid #006858; outline-offset: 2px; }
      .close { background: transparent; font-size: 21px; min-width: 36px;
        margin: -2px -3px 0 0; padding: 0; line-height: 1; }
      .refresh { background: var(--accent); color: #fff; }
      .list { max-height: min(42vh, 362px); overflow: auto; overscroll-behavior: contain;
        list-style: none; margin: 12px 0 0; padding: 0 16px; }
      .list:empty { display: none; }
      li { display: flex; align-items: center; justify-content: space-between; gap: 10px;
        min-height: 48px; border-top: 1px solid var(--line); padding: 6px 0; }
      .person { overflow-wrap: anywhere; min-width: 0; font-weight: 650; }
      .role { display: block; font-size: 12px; color: var(--muted); font-weight: 400; }
      .chat { background: #e4f3ee; color: var(--accent); font-size: 13px; }
      footer { padding: 10px 16px 13px; color: var(--muted); font-size: 12px; }
    </style>
    <section class="panel" aria-labelledby="title">
      <header>
        <div><h2 id="title">Thành viên nhóm</h2><p id="group" hidden></p></div>
        <button class="close" type="button" aria-label="Đóng tiện ích">×</button>
      </header>
      <div class="body">
        <p id="status" role="status">Mở nhóm trên Zalo Web, rồi vào Thông tin hội thoại → Thành viên nhóm.</p>
        <div class="actions">
          <input id="search" type="search" aria-label="Tìm theo tên thành viên"
            placeholder="Tìm theo tên" hidden>
          <button class="refresh" type="button">Đọc danh sách</button>
        </div>
      </div>
      <ul class="list" aria-label="Danh sách thành viên"></ul>
      <footer>Tin nhắn được soạn và gửi trong Zalo Web.</footer>
    </section>`;
  document.body.append(host);

  const status = shadow.getElementById("status");
  const search = shadow.getElementById("search");
  const group = shadow.getElementById("group");
  const list = shadow.querySelector(".list");
  const refresh = shadow.querySelector(".refresh");
  const close = shadow.querySelector(".close");

  let snapshot;
  let busy = false;
  let complete = false;
  let members = [];
  let showingProfile = false;

  function groupName() {
    return read(Array.from(document.querySelectorAll(".header-title")).find(visible));
  }

  function memberRoot() {
    return Array.from(document.querySelectorAll(listSelector)).find(visible);
  }

  function report(message) {
    status.textContent = message;
  }

  function reset(message) {
    snapshot = undefined;
    members = [];
    complete = false;
    search.value = "";
    search.hidden = true;
    group.hidden = true;
    group.textContent = "";
    list.replaceChildren();
    list.scrollTop = 0;
    refresh.textContent = "Đọc danh sách";
    report(message);
  }

  function getScroller(root) {
    const row = root.querySelector(rowSelector);
    for (let element = row?.parentElement; element && root.contains(element); element = element.parentElement) {
      if (/^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowY)
          && element.clientHeight > 0 && element.scrollHeight > element.clientHeight) return element;
    }
    return root;
  }

  function currentRows(root, scroller) {
    const scrollerTop = scroller.getBoundingClientRect().top - scroller.scrollTop;
    return Array.from(root.querySelectorAll(rowSelector), (element) => {
      const text = read(element.querySelector(".chat-box-member__info__name .font-semibold"));
      const name = element.title.trim() || text;
      const role = read(element.querySelector(".chat-box-member__info__sub-title"));
      const top = element.parentElement.style.top;
      const offset = top.endsWith("px") ? Number.parseFloat(top) :
        Math.round(element.getBoundingClientRect().top - scrollerTop);
      return { element, name, role, offset, isSelf: text === "Bạn" || text === "You" };
    }).filter(({ name, element }) => name && visible(element));
  }

  function snapshotIsCurrent() {
    return Boolean(snapshot && snapshot.root === memberRoot() && snapshot.name === groupName());
  }

  function summary() {
    const total = snapshot?.total;
    if (total && members.length < total) {
      return `Đã đọc ${members.length}/${total} thành viên. Kiểm tra quyền xem và danh sách trong Zalo.`;
    }
    return complete ? `${members.length} thành viên hiển thị trong Zalo.` :
      `Đã đọc ${members.length} thành viên. Danh sách có thể chưa đầy đủ.`;
  }

  function renderMembers() {
    const query = normalize(search.value);
    const matches = members.filter(({ name }) => normalize(name).includes(query));
    const rows = document.createDocumentFragment();

    for (const member of matches) {
      const row = document.createElement("li");
      const person = document.createElement("div");
      person.className = "person";
      person.textContent = member.name;
      const details = [member.role, member.isSelf ? "Bạn" : "", member.duplicate].filter(Boolean);
      if (details.length) {
        const role = document.createElement("span");
        role.className = "role";
        role.textContent = details.join(" · ");
        person.append(role);
      }
      row.append(person);

      if (!member.isSelf) {
        const chat = document.createElement("button");
        chat.type = "button";
        chat.className = "chat";
        chat.textContent = "Nhắn tin";
        chat.setAttribute("aria-label", `Nhắn tin cho ${member.name}${member.duplicate ? ", " + member.duplicate : ""}`);
        chat.addEventListener("click", () => openChat(member));
        row.append(chat);
      }
      rows.append(row);
    }

    list.replaceChildren(rows);
    list.scrollTop = 0;
    if (query) report(matches.length ?
      `Tìm thấy ${matches.length} trong ${members.length} thành viên đã đọc.` : "Không tìm thấy tên này.");
    else report(summary());
  }

  async function scan() {
    if (busy || showingProfile) return;
    const root = memberRoot();
    if (!root) {
      reset("Mở nhóm trên Zalo Web, rồi vào Thông tin hội thoại → Thành viên nhóm.");
      return;
    }

    reset("Đang đọc danh sách…");
    busy = true;
    refresh.disabled = true;
    const scroller = getScroller(root);
    const previousScroll = scroller.scrollTop;
    snapshot = { root, scroller, name: groupName(), total: 0 };
    group.textContent = snapshot.name;
    group.hidden = !snapshot.name;
    const found = new Map();

    try {
      scroller.scrollTop = 0;
      await wait(300);
      if (host.hidden || !snapshotIsCurrent()) return;
      const filters = Array.from(root.querySelectorAll('input:not([type="checkbox"]):not([type="radio"])'));
      if (filters.some((input) => visible(input) && input.value.trim())) {
        report("Xóa ô tìm kiếm trong danh sách thành viên của Zalo rồi bấm Đọc danh sách.");
        return;
      }
      const title = Array.from(root.querySelectorAll(".chat-box-member__title"))
        .map(read).find((text) => /\([\d.,\s]+\)/.test(text)) || "";
      snapshot.total = Number(title.match(/\(([\d.,\s]+)\)/)?.[1].replace(/\D/g, "")) || 0;

      for (let step = 0; step < 450; step += 1) {
        if (host.hidden || !snapshotIsCurrent()) return;
        for (const { element, ...member } of currentRows(root, scroller)) {
          found.set(member.offset, member);
        }
        report(`Đang đọc… ${found.size}${snapshot.total ? "/" + snapshot.total : ""} thành viên`);

        const bottom = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        if (bottom - scroller.scrollTop <= 1) {
          await wait(190);
          if (host.hidden || !snapshotIsCurrent()) return;
          for (const { element, ...member } of currentRows(root, scroller)) {
            found.set(member.offset, member);
          }
          if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1) {
            complete = true;
            break;
          }
        }
        scroller.scrollTop += Math.max(Math.floor(scroller.clientHeight * .75), 64);
        await wait(90);
      }

      if (!found.size) {
        reset("Zalo chưa hiện thành viên nào. Mở lại danh sách rồi thử lại.");
        return;
      }

      members = [...found.values()].sort((a, b) => a.offset - b.offset);
      const duplicates = new Map();
      for (const member of members) {
        const key = normalize(member.name);
        if (!duplicates.has(key)) duplicates.set(key, []);
        duplicates.get(key).push(member);
      }
      for (const entries of duplicates.values()) {
        if (entries.length < 2) continue;
        entries.forEach((member, index) => {
          member.duplicate = `Trùng tên ${index + 1}/${entries.length}`;
        });
      }

      search.hidden = false;
      refresh.textContent = "Đọc lại";
      renderMembers();
      search.focus();
    } finally {
      if (!snapshotIsCurrent()) {
        reset("Danh sách đã thay đổi. Mở Thành viên nhóm rồi bấm Đọc danh sách.");
      }
      if (root === memberRoot()) scroller.scrollTop = previousScroll;
      refresh.disabled = false;
      busy = false;
    }
  }

  async function openChat(member) {
    if (busy || showingProfile) return;
    if (!snapshotIsCurrent()) {
      reset("Bạn đã đổi nhóm. Mở Thành viên nhóm rồi bấm Đọc danh sách.");
      return;
    }
    if ([...document.querySelectorAll(chatSelector)].some(visible)) {
      report("Đóng hồ sơ đang mở trong Zalo rồi bấm Nhắn tin lần nữa.");
      return;
    }

    busy = true;
    try {
      const { root, scroller } = snapshot;
      scroller.scrollTop = Math.max(0, member.offset - 80);
      await wait(170);
      const row = snapshotIsCurrent() && currentRows(root, scroller).find(
        ({ offset, name, role, isSelf }) => offset === member.offset && name === member.name &&
          role === member.role && isSelf === member.isSelf
      );
      if (!row || host.hidden) {
        report("Vị trí thành viên đã thay đổi. Bấm Đọc lại để cập nhật.");
        return;
      }

      const rowChat = Array.from(row.element.querySelectorAll("button, [role=button]"))
        .find((element) => visible(element) && /^(nhan tin|message|chat)$/.test(normalize(read(element))));
      if (rowChat) {
        host.hidden = true;
        rowChat.click();
        return;
      }

      row.element.click();
      showingProfile = true;
      for (let attempt = 0; attempt < 18; attempt += 1) {
        await wait(100);
        if (host.hidden) return;
        const actions = Array.from(document.querySelectorAll(chatSelector)).filter(visible);
        if (actions.length > 1) break;
        const action = actions[0];
        const profile = action?.closest(".friend-profile");
        const profileName = read(profile?.querySelector(".friend-profile__display-name"));
        if (action && !action.matches(':disabled, [aria-disabled="true"]') &&
          profileName && profileName === member.name) {
          host.hidden = true;
          action.click();
          return;
        }
      }
      host.hidden = true;
      report("Nếu hồ sơ có nút Nhắn tin, bạn có thể mở chat từ hồ sơ Zalo.");
    } finally {
      busy = false;
      showingProfile = false;
    }
  }

  function togglePanel() {
    host.hidden = !host.hidden;
    if (host.hidden) return;
    if (!snapshotIsCurrent()) scan();
    else if (!search.hidden) search.focus();
  }

  close.addEventListener("click", () => { host.hidden = true; });
  refresh.addEventListener("click", scan);
  search.addEventListener("input", renderMembers);
  host.addEventListener("toggle-panel", togglePanel);
  shadow.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      host.hidden = true;
    }
  });
  const monitor = setInterval(() => {
    if (!host.isConnected) clearInterval(monitor);
    if (snapshot && !busy && !snapshotIsCurrent()) {
      reset("Mở danh sách thành viên trong nhóm đang chọn rồi bấm Đọc danh sách.");
    }
  }, 500);

  scan();
})();
