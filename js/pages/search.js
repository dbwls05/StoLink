// 검색 결과 카드 랜더링 (영화 + 드라마·TV + 웹툰)
// - 영화      : TMDB search/movie
// - 드라마·TV : TMDB search/tv
// - 웹툰      : 만화규장각 제목 검색 (키가 없거나 실패하면 웹툰만 0건, 나머지는 그대로 나옴)
// - 필터 칩   : 전체 / 영화 / 드라마·TV / 웹툰 (각 개수 표시)
// - 정렬 칩   : 누를 때마다 관련도순 → 최신순 → 평점순
import * as tmdb from "../api/tmdb.js";

// kmas.js 가 옛날 버전이거나 없어도 페이지 전체가 멈추지 않게 따로 불러옴
const kmas = await import("../api/kmas.js").catch(() => ({}));

const IMG = "https://image.tmdb.org/t/p/w500";

// 장르 번호 → 이름 (영화·드라마 공통, 카드에 최대 2개 표시)
const genreMap = new Map();
async function loadGenres() {
  const lists = await Promise.all([
    tmdb.getGenreList("movie"),
    tmdb.getGenreList("tv"),
  ]).catch(() => []);
  lists.flat().forEach((g) => genreMap.set(g.id, g.name));
}
const genreText = (ids = []) =>
  ids
    .slice(0, 2)
    .map((id) => genreMap.get(id))
    .filter(Boolean)
    .join(", ");

const param = new URLSearchParams(location.search);
const query = (param.get("q") || "").trim();

// HTML 에 넣을 글자 안전하게 바꾸기
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

// 공백·기호 빼고 비교 ("미생 1" → "미생1")
const compact = (s) =>
  String(s || "")
    .replace(/[\s\p{P}\p{S}]/gu, "")
    .toLowerCase();

// 검색어와 제목이 얼마나 맞는지 (2: 똑같음, 1: 검색어로 시작, 0: 그 외)
function exactness(title) {
  const t = compact(title);
  const q = compact(query);
  if (!q) return 0;
  if (t === q) return 2;
  if (t.startsWith(q)) return 1;
  return 0;
}

/* ─────────────────────────────
   1. 데이터 가져오기 → 같은 모양으로 맞추기
   { type, id, title, year, date, poster, desc, score, platform, href, rank, exact }
───────────────────────────── */

function fromMovie(m, i) {
  return {
    type: "movie",
    id: m.id,
    title: m.title,
    date: m.release_date || "",
    poster: m.poster_path ? IMG + m.poster_path : "",
    desc: m.overview,
    genre: genreText(m.genre_ids),
    score: m.vote_average || 0,
    platform: "",
    href: `detail.html?type=movie&id=${m.id}`,
    rank: i,
  };
}

function fromTv(t, i) {
  return {
    type: "tv",
    id: t.id,
    title: t.name,
    date: t.first_air_date || "",
    poster: t.poster_path ? IMG + t.poster_path : "",
    desc: t.overview,
    genre: genreText(t.genre_ids),
    score: t.vote_average || 0,
    platform: "",
    href: `detail.html?type=tv&id=${t.id}`,
    rank: i,
  };
}

// 만화규장각 이미지 주소 (프록시를 거치면 127.0.0.1 주소로 와서 원래 주소로 바꿈)
function kmasImageUrl(url) {
  if (!url) return "";
  try {
    const { pathname, search } = new URL(url, "https://www.kmas.or.kr");
    return `https://www.kmas.or.kr${pathname}${search}`;
  } catch {
    return "";
  }
}

const BRAND_WEBTOON = /브랜드\s*웹툰|본\s*(콘텐츠|컨텐츠)는/;
const firstName = (s) =>
  String(s || "")
    .split(/[,/·&]|\s+/)
    .map((n) => n.trim())
    .filter(Boolean)[0] || "";

// 만화규장각은 같은 작품이 권수·플랫폼마다 따로 와서 '작품명 + 글작가' 로 하나로 묶음
function groupWebtoons(items) {
  const works = new Map();

  items.forEach((item) => {
    const title = (item.prdctNm || item.title || "").replace(/\s*\d+\s*$/, ""); // "미생 1" → "미생"
    if (!title) return;
    if (BRAND_WEBTOON.test(item.outline || "")) return; // 광고(브랜드) 웹툰 제외

    const writer = firstName(item.sntncWritrNm) || firstName(item.pictrWritrNm);
    const key = compact(title) + "|" + writer;
    const saved = works.get(key) || {
      type: "webtoon",
      title,
      writer,
      date: "",
      poster: "",
      desc: "",
      score: null,
      genre: "",
      platforms: [],
      href: `detail.html?type=webtoon&title=${encodeURIComponent(title)}&writer=${encodeURIComponent(writer)}`,
      rank: works.size,
    };

    if (item.pltfomCdNm && !saved.platforms.includes(item.pltfomCdNm)) {
      saved.platforms.push(item.pltfomCdNm);
      // 웹툰 기록(플랫폼 있음)의 표지를 우선
      saved.poster = kmasImageUrl(item.imageDownloadUrl) || saved.poster;
    }
    saved.poster ||= kmasImageUrl(item.imageDownloadUrl);
    saved.desc ||= item.outline || "";
    saved.genre ||= item.mainGenreCdNm || "";
    works.set(key, saved);
  });

  return [...works.values()].map((w) => ({
    ...w,
    platform:
      w.platforms.length > 1
        ? `${w.platforms[0]} 외 ${w.platforms.length - 1}`
        : w.platforms[0] || "",
  }));
}

// 홈 "유형별로 둘러보기" → search.html?type=movie|drama|tv|webtoon
const BROWSE = {
  movie: { label: "영화", filter: "movie" },
  drama: { label: "드라마", filter: "tv", genres: "18" },
  tv: { label: "TV 프로그램", filter: "tv", genres: "10764|10767|99" },
  webtoon: { label: "웹툰", filter: "webtoon" },
};
const browseType = BROWSE[param.get("type")] ? param.get("type") : "";
// 만화규장각에는 인기순위·연재일이 없어서, 플랫폼 목록의 아무 위치에서나 100건씩 가져와 섞어 보여줌
// (숫자는 플랫폼별 대략의 전체 건수)
const WEBTOON_PLATFORMS = { 네이버웹툰: 4000, 카카오웹툰: 2000 };

// 순서 섞기
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

async function loadBrowse() {
  if (browseType === "movie") return ((await tmdb.discoverKoreanMovie()) || []).map(fromMovie);
  if (browseType === "webtoon") {
    // 상세 페이지에서 뒤로 돌아온 경우에는 새로 뽑지 않고 보던 목록을 그대로 보여줌
    const cameBack = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
    const saved = cameBack && sessionStorage.getItem("webtoonBrowse");
    if (saved) return JSON.parse(saved);

    const lists = await Promise.all(
      Object.entries(WEBTOON_PLATFORMS).map(([platform, total]) =>
        kmas.listByPlatform
          ? kmas.listByPlatform(platform, Math.floor(Math.random() * (total - 100)))
          : [],
      ),
    );
    const works = shuffle(groupWebtoons(lists.flat())).map((w, i) => ({ ...w, rank: i }));
    if (works.length) sessionStorage.setItem("webtoonBrowse", JSON.stringify(works));
    return works;
  }
  const tvs = (await tmdb.discoverTv(BROWSE[browseType].genres)) || [];
  return tvs.map(fromTv);
}

async function loadResults() {
  // 웹툰 둘러보기는 TMDB 장르 목록이 필요 없어서 기다리지 않음
  if (!query && browseType === "webtoon") return loadBrowse();
  await loadGenres();
  if (!query && browseType) return loadBrowse();
  // 검색어가 없으면 예전처럼 인기 영화
  if (!query) {
    const movies = (await tmdb.getPopularMovie()) || [];
    return movies.map(fromMovie);
  }

  const [movies, tvs, webtoonItems] = await Promise.all([
    tmdb
      .searchMovie(query)
      .then((r) => r || [])
      .catch(() => []),
    (tmdb.searchTv ? tmdb.searchTv(query) : Promise.resolve([]))
      .then((r) => r || [])
      .catch(() => []),
    (kmas.searchByTitle
      ? kmas.searchByTitle(query)
      : Promise.resolve([])
    ).catch(() => []),
  ]);

  const webtoons = groupWebtoons(webtoonItems)
    // 만화규장각 제목 검색은 글자가 섞여 있기만 해도 나와서("미생" → "음란한 취미생활") 검색어가 제목에 들어간 것만
    .filter((w) => compact(w.title).includes(compact(query)))
    .slice(0, 20);

  return [...movies.map(fromMovie), ...tvs.map(fromTv), ...webtoons].map(
    (r) => ({ ...r, exact: exactness(r.title) }),
  );
}

/* ─────────────────────────────
   2. 필터 · 정렬
───────────────────────────── */

const FILTERS = ["all", "movie", "tv", "webtoon"]; // 칩 순서와 같음
const SORTS = [
  { key: "relevance", label: "관련도순" },
  { key: "latest", label: "최신순" },
  { key: "score", label: "평점순" },
];

let currentFilter = "all";
let currentSort = 0;

// 유형별 둘러보기: 처음 12개, 더보기를 누를 때마다 6개씩 더
const isBrowse = !query && !!browseType;
const FIRST_COUNT = 12;
const MORE_STEP = 6;
let visibleCount = FIRST_COUNT;

function sortResults(list) {
  const sort = SORTS[currentSort].key;
  return [...list].sort((a, b) => {
    if (sort === "latest") return (b.date || "").localeCompare(a.date || "");
    if (sort === "score") return (b.score ?? -1) - (a.score ?? -1);
    // 관련도순: 제목이 똑같은 것 → 검색어로 시작 → 나머지, 같으면 각 검색 결과 순서대로 섞기
    return (b.exact || 0) - (a.exact || 0) || a.rank - b.rank;
  });
}

/* ─────────────────────────────
   3. 그리기
───────────────────────────── */

const TYPE_LABEL = { movie: "영화", tv: "드라마·TV", webtoon: "웹툰" };

function cardHtml(r) {
  const year = r.date ? r.date.slice(0, 4) : "";
  // 웹툰은 연도 대신 연재 플랫폼(네이버웹툰·카카오웹툰 등)을 보여줌
  const first = r.type === "webtoon" ? r.platform : year;
  const meta = [first, r.genre].filter(Boolean).join(" · ") || "-";
  const poster = r.poster
    ? `<img src="${esc(r.poster)}" alt="${esc(r.title)} 포스터" onerror="this.remove()">`
    : "";
  // 웹툰은 평점 데이터가 없어서 별점 줄을 아예 그리지 않음
  const score =
    r.type === "webtoon"
      ? ""
      : `<p class="score">${r.score ? Number(r.score).toFixed(1) : "-"}</p>`;

  return `
    <li class="result-card">
      <a href="${esc(r.href)}">
        <div class="poster">
          ${poster}
          <span class="type-badge">${TYPE_LABEL[r.type]}</span>
        </div>
        <div class="card-text">
          <h3>${esc(r.title)}</h3>
          <p class="meta">${esc(meta)}</p>
          ${score}
        </div>
      </a>
    </li>`;
}

function renderResult() {
  const list = document.getElementById("result-list");
  const shown = sortResults(
    currentFilter === "all"
      ? results
      : results.filter((r) => r.type === currentFilter),
  );

  // 둘러보기에서는 visibleCount 개만 보여주고, 남았으면 더보기 버튼 표시
  const visible = isBrowse ? shown.slice(0, visibleCount) : shown;
  list.innerHTML = visible.length
    ? visible.map(cardHtml).join("")
    : `<li class="result-empty">검색 결과가 없습니다.</li>`;
  document.getElementById("more-btn").hidden = visible.length >= shown.length;

}

// 칩 개수 · 선택 표시
function renderChips() {
  const chips = document.querySelectorAll(".filter .chip:not(.sort)");
  const count = {
    all: results.length,
    movie: results.filter((r) => r.type === "movie").length,
    tv: results.filter((r) => r.type === "tv").length,
    webtoon: results.filter((r) => r.type === "webtoon").length,
  };
  chips.forEach((chip, i) => {
    chip.querySelector("span").textContent = count[FILTERS[i]];
    chip.classList.toggle("active", FILTERS[i] === currentFilter);
  });
  document.getElementById("sort-btn").innerHTML =
    `${SORTS[currentSort].label} <i class="caret"></i>`;
  document
    .querySelectorAll("#sort-menu li")
    .forEach((li, i) => li.classList.toggle("selected", i === currentSort));
}

/* ─────────────────────────────
   4. 시작
───────────────────────────── */

if (isBrowse) {
  // 제목 "인기 영화", 필터 칩 숨김(CSS), 정렬 첫 항목은 "인기순"
  currentFilter = BROWSE[browseType].filter;
  document.querySelector(".search-result").classList.add("browse");
  // 웹툰은 인기순위 데이터가 없어서 "둘러보기" · "기본순"
  const isWebtoon = browseType === "webtoon";
  document.getElementById("result-title").textContent = isWebtoon
    ? "웹툰 둘러보기"
    : `인기 ${BROWSE[browseType].label}`;
  SORTS[0].label = isWebtoon ? "기본순" : "인기순";
  document.querySelector('#sort-menu li[data-sort="relevance"]').textContent =
    SORTS[0].label;
} else {
  document.getElementById("keyword").textContent = query || "인기영화";
}
document.querySelector(".search-bar input").value = query;

// 불러오는 동안 로딩 표시 (웹툰은 여러 번 검색해서 오래 걸림)
document.getElementById("result-list").innerHTML =
  `<li class="result-loading"><i class="spinner"></i>불러오는 중...</li>`;

const results = await loadResults();
renderChips();
renderResult();

// 필터 칩
document.querySelector(".filter").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip:not(.sort)");
  if (!chip) return;
  const chips = [...document.querySelectorAll(".filter .chip:not(.sort)")];
  currentFilter = FILTERS[chips.indexOf(chip)];
  renderChips();
  renderResult();
});

// 더보기
document.getElementById("more-btn").addEventListener("click", () => {
  visibleCount += MORE_STEP;
  renderResult();
});

// 정렬 드롭다운
const sortMenu = document.getElementById("sort-menu");
document.getElementById("sort-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  sortMenu.hidden = !sortMenu.hidden;
});
sortMenu.addEventListener("click", (e) => {
  const li = e.target.closest("li[data-sort]");
  if (!li) return;
  currentSort = SORTS.findIndex((o) => o.key === li.dataset.sort);
  visibleCount = FIRST_COUNT; // 정렬을 바꾸면 다시 처음 개수부터
  sortMenu.hidden = true;
  renderChips();
  renderResult();
});
document.addEventListener("click", () => (sortMenu.hidden = true));
