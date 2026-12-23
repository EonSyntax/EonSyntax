import fs from "node:fs";

const username = "EonSyntax";
const token = process.env.STATS_TOKEN;
if (!token) throw new Error("Missing STATS_TOKEN secret");

const endpoint = "https://" + "api." + "github.com" + "/graphql";
const svgNs = "http://" + "www." + "w3.org" + "/2000/svg";

async function gql(query, variables = {}) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "eon-all-time-stats",
    },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} non-JSON response: ${text.slice(0, 200)}`);
  }
  if (!res.ok || json.errors) {
    throw new Error(JSON.stringify(json.errors || json));
  }
  return json.data;
}

const meta = await gql(
  `query($login: String!) {
    user(login: $login) {
      name
      createdAt
      pullRequests { totalCount }
      issues { totalCount }
      repositories(ownerAffiliations: OWNER, first: 100) {
        nodes { stargazerCount }
        pageInfo { hasNextPage endCursor }
      }
      repositoriesContributedTo(
        contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]
        includeUserRepositories: true
      ) {
        totalCount
      }
    }
  }`,
  { login: username }
);

const user = meta.user;
let stars = user.repositories.nodes.reduce((sum, r) => sum + r.stargazerCount, 0);
let pageInfo = user.repositories.pageInfo;

while (pageInfo.hasNextPage) {
  const next = await gql(
    `query($login: String!, $cursor: String) {
      user(login: $login) {
        repositories(ownerAffiliations: OWNER, first: 100, after: $cursor) {
          nodes { stargazerCount }
          pageInfo { hasNextPage endCursor }
        }
      }
    }`,
    { login: username, cursor: pageInfo.endCursor }
  );
  stars += next.user.repositories.nodes.reduce((sum, r) => sum + r.stargazerCount, 0);
  pageInfo = next.user.repositories.pageInfo;
}

const startYear = new Date(user.createdAt).getUTCFullYear();
const endYear = new Date().getUTCFullYear();
let totalCommits = 0;

for (let year = startYear; year <= endYear; year++) {
  const from = `${year}-01-01T00:00:00Z`;
  const to = `${year}-12-31T23:59:59Z`;
  const yearly = await gql(
    `query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          totalCommitContributions
          restrictedContributionsCount
        }
      }
    }`,
    { login: username, from, to }
  );
  const cc = yearly.user.contributionsCollection;
  totalCommits += cc.totalCommitContributions + cc.restrictedContributionsCount;
}

const totalPRs = user.pullRequests.totalCount;
const totalIssues = user.issues.totalCount;
const contributedTo = user.repositoriesContributedTo.totalCount;

const score =
  totalCommits * 0.25 +
  totalPRs * 2 +
  totalIssues * 1 +
  stars * 4 +
  contributedTo * 1.5;

const [rank, progress] =
  score >= 500 ? ["S", 0.92]
  : score >= 250 ? ["A+", 0.8]
  : score >= 120 ? ["A", 0.68]
  : score >= 60 ? ["B+", 0.52]
  : score >= 30 ? ["B", 0.36]
  : ["C", 0.16];

const radius = 40;
const circumference = 2 * Math.PI * radius;
const dashOffset = (circumference * (1 - progress)).toFixed(2);
const title = `${user.name || username}'s GitHub Stats`
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;");

const currentYear = new Date().getFullYear();
const rows = [
  ["Total Stars Earned:", stars],
  ["Total Commits for ${currentYear}:", totalCommits],
  ["Total PRs:", totalPRs],
  ["Total Issues:", totalIssues],
  ["Contributed to ${currentYear}:", contributedTo],
];

const rowsSvg = rows
  .map(([label, value], i) => {
    const y = 84 + i * 25;
    return `
  <text x="25" y="${y}" class="stat bold">${label}</text>
  <text x="230" y="${y}" class="stat bold">${value}</text>`;
  })
  .join("");

const svg = `<svg width="495" height="210" viewBox="0 0 495 210" fill="none" xmlns="${svgNs}">
  <style>
    .header { font: 600 18px 'Segoe UI', Ubuntu, Sans-Serif; fill: #f0b429; }
    .stat { font: 600 14px 'Segoe UI', Ubuntu, 'Helvetica Neue', Sans-Serif; fill: #ffffff; }
    .bold { font-weight: 700; }
    .rank-text { font: 800 24px 'Segoe UI', Ubuntu, Sans-Serif; fill: #ffffff; }
  </style>
  <rect x="0.5" y="0.5" rx="4.5" height="209" width="494" fill="#000000" stroke="#e4e2e2"/>
  <text x="25" y="42" class="header">${title}</text>
  ${rowsSvg}
  <g transform="translate(395, 118)">
    <circle cx="0" cy="0" r="${radius}" stroke="#4a370d" stroke-width="6" fill="none"/>
    <circle cx="0" cy="0" r="${radius}" stroke="#f0b429" stroke-width="6" fill="none"
      stroke-linecap="round"
      stroke-dasharray="${circumference.toFixed(2)}"
      stroke-dashoffset="${dashOffset}"
      transform="rotate(-90)"/>
    <text x="0" y="8" text-anchor="middle" class="rank-text">${rank}</text>
  </g>
</svg>
`;

fs.writeFileSync("stats-card.svg", svg, "utf8");
