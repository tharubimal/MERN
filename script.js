const searchInput = document.getElementById("search");
const searchBtn = document.getElementById("search-btn");
const profileContainer = document.getElementById("profile-container");
const errorContainer = document.getElementById("error-container");
const avatar = document.getElementById("avatar");
const nameElement = document.getElementById("name");
const usernameElement = document.getElementById("username");
const bioElement = document.getElementById("bio");
const locationElement = document.getElementById("location");
const joinedDateElement = document.getElementById("joined-date");
const profileLink = document.getElementById("profile-link");
const followers = document.getElementById("followers");
const following = document.getElementById("following");
const repos = document.getElementById("repos");
const companyElement = document.getElementById("company");
const blogElement = document.getElementById("blog");
const twitterElement = document.getElementById("twitter");
const companyContainer = document.getElementById("company-container");
const blogContainer = document.getElementById("blog-container");
const twitterContainer = document.getElementById("twitter-container");
const reposContainer = document.getElementById("repos-container");
const quickUserButtons = document.querySelectorAll(".quick-user-btn");
const suggestionsList = document.getElementById("suggestions-list");
const statusMessage = document.getElementById("status-message");
const repoSort = document.getElementById("repo-sort");
const repoFilterInput = document.getElementById("repo-filter");
const reposPagination = document.getElementById("repos-pagination");
const reposPrevBtn = document.getElementById("repos-prev");
const reposNextBtn = document.getElementById("repos-next");
const reposPageInfo = document.getElementById("repos-page-info");
const recentSearchesContainer = document.getElementById("recent-searches");
const recentSearchesList = document.getElementById("recent-searches-list");

let currentUserAbortController = null;
let currentReposAbortController = null;
let currentSuggestAbortController = null;
let suggestions = [];
let activeSuggestionIndex = -1;
let suggestionDebounceTimer = null;
let currentReposData = [];
let currentReposView = [];
let reposCurrentPage = 1;
const reposPerPage = 6;

const CACHE_TTL_MS = 10 * 60 * 1000;
const USER_CACHE_KEY = "gh_finder_user_cache_v1";
const REPOS_CACHE_KEY = "gh_finder_repos_cache_v1";
const RECENT_SEARCHES_KEY = "gh_finder_recent_searches_v1";
const RECENT_SEARCHES_LIMIT = 6;

const customDisplayNames = {
  burakorkmez: "Bimal Tharu Kumal",
  tharubimal: "Bimal Tharu Kumal",
  amirbr996: "Amir Bhattarai",
  regmiabinash: "Abinash Regmi",
};

searchBtn.addEventListener("click", searchUser);
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    moveSuggestion(1);
    return;
  }

  if (e.key === "ArrowUp") {
    e.preventDefault();
    moveSuggestion(-1);
    return;
  }

  if (e.key === "Enter") {
    e.preventDefault();

    if (suggestions.length > 0 && activeSuggestionIndex >= 0) {
      applySuggestion(suggestions[activeSuggestionIndex]);
      return;
    }

    searchUser();
  }

  if (e.key === "Escape") {
    clearSuggestions();
  }
});

searchInput.addEventListener("input", () => {
  scheduleSuggestionsFetch();
});

searchInput.addEventListener("blur", () => {
  // Allow clicks on suggestions before hiding the list.
  setTimeout(clearSuggestions, 120);
});

quickUserButtons.forEach((button) => {
  button.addEventListener("click", () => {
    searchInput.value = button.dataset.username || "";
    clearSuggestions();
    searchUser();
  });
});

repoSort.addEventListener("change", () => {
  if (currentReposData.length > 0) {
    reposCurrentPage = 1;
    renderReposWithSort(currentReposData);
  }
});

repoFilterInput.addEventListener("input", () => {
  reposCurrentPage = 1;
  renderReposWithSort(currentReposData);
});

reposPrevBtn.addEventListener("click", () => {
  if (reposCurrentPage > 1) {
    reposCurrentPage -= 1;
    displayCurrentReposPage();
  }
});

reposNextBtn.addEventListener("click", () => {
  const totalPages = Math.max(1, Math.ceil(currentReposView.length / reposPerPage));
  if (reposCurrentPage < totalPages) {
    reposCurrentPage += 1;
    displayCurrentReposPage();
  }
});

async function searchUser() {
  const username = searchInput.value.trim();

  if (!username) return alert("Please enter a username");

  const normalizedUsername = username.toLowerCase();

  if (currentUserAbortController) currentUserAbortController.abort();
  currentUserAbortController = new AbortController();

  try {
    // reset the ui
    profileContainer.classList.add("hidden");
    errorContainer.classList.add("hidden");
    clearSuggestions();
    setSearchingState(true);
    showStatus(`Searching for @${username}...`);

    const cachedUserData = getCachedItem(USER_CACHE_KEY, normalizedUsername);
    const userData = cachedUserData || (await fetchUserFromApi(username));

    if (!cachedUserData) {
      setCachedItem(USER_CACHE_KEY, normalizedUsername, userData);
    }

    displayUserData(userData);
    pushRecentSearch(userData.login);

    await fetchRepositories(userData.repos_url, userData.login.toLowerCase());

    showStatus(
      cachedUserData
        ? `Showing profile for @${userData.login} (from cache)`
        : `Showing profile for @${userData.login}`,
      "success"
    );
  } catch (error) {
    if (error.name === "AbortError") return;
    showError();
    showStatus(error.message || "Unable to fetch user profile.", "error");
  } finally {
    setSearchingState(false);
  }
}

async function fetchUserFromApi(username) {
  const response = await fetch(`https://api.github.com/users/${username}`, {
    signal: currentUserAbortController.signal,
    headers: {
      Accept: "application/vnd.github+json",
    },
  });

  if (response.status === 403) {
    throw new Error("GitHub API rate limit reached. Please wait and try again.");
  }

  if (!response.ok) throw new Error("User not found");

  return response.json();
}

async function fetchRepositories(reposUrl, usernameKey) {
  if (currentReposAbortController) currentReposAbortController.abort();
  currentReposAbortController = new AbortController();

  reposContainer.innerHTML = '<div class="loading-repos">Loading repositories...</div>';
  reposPagination.classList.add("hidden");

  try {
    const cachedRepos = getCachedItem(REPOS_CACHE_KEY, usernameKey);
    if (cachedRepos) {
      currentReposData = cachedRepos;
      reposCurrentPage = 1;
      renderReposWithSort(cachedRepos);
      return;
    }

    const response = await fetch(reposUrl + "?per_page=60", {
      signal: currentReposAbortController.signal,
      headers: {
        Accept: "application/vnd.github+json",
      },
    });

    if (!response.ok) {
      throw new Error("Unable to fetch repositories right now.");
    }

    const repos = await response.json();
    currentReposData = repos;
    setCachedItem(REPOS_CACHE_KEY, usernameKey, repos);
    reposCurrentPage = 1;
    renderReposWithSort(repos);
  } catch (error) {
    if (error.name === "AbortError") return;
    reposContainer.innerHTML = `<div class="no-repos">${error.message}</div>`;
  }
}

function renderReposWithSort(reposData) {
  const sorted = [...reposData];
  const filterText = repoFilterInput.value.trim().toLowerCase();

  switch (repoSort.value) {
    case "stars":
      sorted.sort((a, b) => b.stargazers_count - a.stargazers_count);
      break;
    case "forks":
      sorted.sort((a, b) => b.forks_count - a.forks_count);
      break;
    case "name":
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    default:
      sorted.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
      break;
  }

  if (filterText) {
    currentReposView = sorted.filter((repo) => {
      const name = repo.name ? repo.name.toLowerCase() : "";
      const language = repo.language ? repo.language.toLowerCase() : "";
      return name.includes(filterText) || language.includes(filterText);
    });
  } else {
    currentReposView = sorted;
  }

  displayCurrentReposPage();
}

function displayCurrentReposPage() {
  if (currentReposView.length === 0) {
    reposPagination.classList.add("hidden");
    displayRepos([]);
    return;
  }

  const totalPages = Math.max(1, Math.ceil(currentReposView.length / reposPerPage));
  reposCurrentPage = Math.min(reposCurrentPage, totalPages);

  const startIndex = (reposCurrentPage - 1) * reposPerPage;
  const endIndex = startIndex + reposPerPage;
  const currentPageRepos = currentReposView.slice(startIndex, endIndex);

  reposPageInfo.textContent = `Page ${reposCurrentPage} of ${totalPages}`;
  reposPrevBtn.disabled = reposCurrentPage <= 1;
  reposNextBtn.disabled = reposCurrentPage >= totalPages;
  reposPagination.classList.toggle("hidden", totalPages <= 1);

  displayRepos(currentPageRepos);
}

function displayRepos(repoList) {
  if (repoList.length === 0) {
    reposContainer.innerHTML = '<div class="no-repos">No repositories found</div>';
    return;
  }

  reposContainer.innerHTML = "";

  repoList.forEach((repo) => {
    const repoCard = document.createElement("div");
    repoCard.className = "repo-card";

    const updatedAt = formatDate(repo.updated_at);

    repoCard.innerHTML = `
      <a href="${repo.html_url}" target="_blank" class="repo-name">
        <i class="fas fa-code-branch"></i> ${repo.name}
      </a>
      <p class="repo-description">${repo.description || "No description available"}</p>
      <div class="repo-meta">
        ${
          repo.language
            ? `
          <div class="repo-meta-item">
            <i class="fas fa-circle"></i> ${repo.language}
          </div>
        `
            : ""
        }
        <div class="repo-meta-item">
          <i class="fas fa-star"></i> ${repo.stargazers_count}
        </div>
        <div class="repo-meta-item">
          <i class="fas fa-code-fork"></i> ${repo.forks_count}
        </div>
        <div class="repo-meta-item">
          <i class="fas fa-history"></i> ${updatedAt}
        </div>
      </div>
    `;

    reposContainer.appendChild(repoCard);
  });
}

function displayUserData(user) {
  const normalizedLogin = (user.login || "").toLowerCase();
  const displayName = customDisplayNames[normalizedLogin] || user.name || user.login;

  avatar.src = user.avatar_url;
  avatar.alt = `${user.login} avatar`;
  nameElement.textContent = displayName;
  usernameElement.textContent = `@${user.login}`;
  bioElement.textContent = user.bio || "No bio available";

  locationElement.textContent = user.location || "Not specified";
  joinedDateElement.textContent = formatDate(user.created_at);

  profileLink.href = user.html_url;
  followers.textContent = user.followers;
  following.textContent = user.following;
  repos.textContent = user.public_repos;

  if (user.company) companyElement.textContent = user.company;
  else companyElement.textContent = "Not specified";

  if (user.blog) {
    blogElement.textContent = user.blog;
    blogElement.href = user.blog.startsWith("http") ? user.blog : `https://${user.blog}`;
  } else {
    blogElement.textContent = "No website";
    blogElement.href = "#";
  }

  blogContainer.style.display = "flex";

  if (user.twitter_username) {
    twitterElement.textContent = `@${user.twitter_username}`;
    twitterElement.href = `https://twitter.com/${user.twitter_username}`;
  } else {
    twitterElement.textContent = "No Twitter";
    twitterElement.href = "#";
  }

  twitterContainer.style.display = "flex";

  // show the profile
  profileContainer.classList.remove("hidden");
}

function showError() {
  errorContainer.classList.remove("hidden");
  profileContainer.classList.add("hidden");
}

function showStatus(message, type = "info") {
  statusMessage.textContent = message;
  statusMessage.classList.remove("hidden", "is-error", "is-success");

  if (type === "error") statusMessage.classList.add("is-error");
  if (type === "success") statusMessage.classList.add("is-success");
}

function setSearchingState(isSearching) {
  searchBtn.disabled = isSearching;
  searchBtn.textContent = isSearching ? "Searching..." : "Search";
}

function scheduleSuggestionsFetch() {
  const query = searchInput.value.trim();

  if (suggestionDebounceTimer) clearTimeout(suggestionDebounceTimer);

  if (query.length < 2) {
    clearSuggestions();
    return;
  }

  suggestionDebounceTimer = setTimeout(() => {
    fetchSuggestions(query);
  }, 260);
}

async function fetchSuggestions(query) {
  if (currentSuggestAbortController) currentSuggestAbortController.abort();
  currentSuggestAbortController = new AbortController();

  try {
    const response = await fetch(
      `https://api.github.com/search/users?q=${encodeURIComponent(query)}+in:login&per_page=5`,
      {
        signal: currentSuggestAbortController.signal,
        headers: {
          Accept: "application/vnd.github+json",
        },
      }
    );

    if (!response.ok) {
      clearSuggestions();
      return;
    }

    const data = await response.json();
    suggestions = (data.items || []).map((user) => user.login);
    activeSuggestionIndex = -1;
    renderSuggestions();
  } catch (error) {
    if (error.name !== "AbortError") clearSuggestions();
  }
}

function renderSuggestions() {
  if (suggestions.length === 0) {
    clearSuggestions();
    return;
  }

  suggestionsList.innerHTML = "";
  searchInput.setAttribute("aria-expanded", "true");
  suggestionsList.classList.remove("hidden");

  suggestions.forEach((login, index) => {
    const item = document.createElement("li");
    item.className = "suggestion-item";
    item.textContent = login;
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(index === activeSuggestionIndex));

    if (index === activeSuggestionIndex) item.classList.add("active");

    item.addEventListener("mousedown", (e) => {
      e.preventDefault();
      applySuggestion(login);
    });

    suggestionsList.appendChild(item);
  });
}

function moveSuggestion(direction) {
  if (suggestions.length === 0) return;

  activeSuggestionIndex += direction;

  if (activeSuggestionIndex < 0) {
    activeSuggestionIndex = suggestions.length - 1;
  } else if (activeSuggestionIndex >= suggestions.length) {
    activeSuggestionIndex = 0;
  }

  renderSuggestions();
}

function applySuggestion(login) {
  searchInput.value = login;
  clearSuggestions();
  searchUser();
}

function clearSuggestions() {
  suggestions = [];
  activeSuggestionIndex = -1;
  suggestionsList.classList.add("hidden");
  suggestionsList.innerHTML = "";
  searchInput.setAttribute("aria-expanded", "false");
}

function getStorageMap(storageKey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || "{}");
  } catch (error) {
    return {};
  }
}

function setStorageMap(storageKey, value) {
  localStorage.setItem(storageKey, JSON.stringify(value));
}

function getCachedItem(storageKey, itemKey) {
  const map = getStorageMap(storageKey);
  const entry = map[itemKey];

  if (!entry) return null;

  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    delete map[itemKey];
    setStorageMap(storageKey, map);
    return null;
  }

  return entry.data;
}

function setCachedItem(storageKey, itemKey, data) {
  const map = getStorageMap(storageKey);
  map[itemKey] = {
    timestamp: Date.now(),
    data,
  };
  setStorageMap(storageKey, map);
}

function getRecentSearches() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function setRecentSearches(value) {
  localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(value));
}

function pushRecentSearch(login) {
  const normalized = (login || "").toLowerCase();
  if (!normalized) return;

  const recent = getRecentSearches().filter((item) => item.toLowerCase() !== normalized);
  recent.unshift(login);
  const nextRecent = recent.slice(0, RECENT_SEARCHES_LIMIT);
  setRecentSearches(nextRecent);
  renderRecentSearches();
}

function renderRecentSearches() {
  const recent = getRecentSearches();
  recentSearchesList.innerHTML = "";

  if (recent.length === 0) {
    recentSearchesContainer.classList.add("hidden");
    return;
  }

  recent.forEach((login) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent-btn";
    button.textContent = `@${login}`;
    button.addEventListener("click", () => {
      searchInput.value = login;
      searchUser();
    });
    recentSearchesList.appendChild(button);
  });

  recentSearchesContainer.classList.remove("hidden");
}

function formatDate(dateString) {
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

renderRecentSearches();
searchInput.value = "tharubimal";
searchUser();