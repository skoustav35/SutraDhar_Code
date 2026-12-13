import type { JSX } from "solid-js"
import type { McpLocalConfig, McpRemoteConfig } from "@sutradhar/sdk/v2/client"

export type McpPresetCategory = "developer" | "design" | "search" | "cloud"

export interface McpPreset {
  readonly id: string
  readonly name: string
  readonly tagline: string
  readonly category: McpPresetCategory
  readonly keyLabel: string
  readonly keyPlaceholder: string
  readonly docsUrl: string
  readonly logo: () => JSX.Element
  readonly buildConfig: (apiKey: string) => McpRemoteConfig | McpLocalConfig
}

export const MCP_PRESETS: readonly McpPreset[] = [
  {
    id: "github",
    name: "GitHub",
    tagline: "Repos, pull requests, issues, Actions & code search.",
    category: "developer",
    keyLabel: "Personal Access Token",
    keyPlaceholder: "ghp_••••••••••••••••••••",
    docsUrl: "https://github.com/settings/tokens",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://api.githubcopilot.com/mcp/",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="#181717" aria-hidden="true">
        <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
      </svg>
    ),
  },
  {
    id: "linear",
    name: "Linear",
    tagline: "Issues, projects, cycles & product roadmaps.",
    category: "developer",
    keyLabel: "API Key",
    keyPlaceholder: "lin_api_••••••••••••••••",
    docsUrl: "https://linear.app/settings/api",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.linear.app/mcp",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="#5E6AD2" aria-hidden="true">
        <path d="M2.11 13.72a9.97 9.97 0 0 0 8.17 8.17l-8.17-8.17Zm-.11-2.6 10.88 10.88c.63-.05 1.24-.16 1.83-.32L2.32 9.29c-.16.59-.27 1.2-.32 1.83Zm1.04-3.7 13.54 13.54c.47-.22.92-.47 1.35-.76L3.8 6.07c-.29.43-.54.88-.76 1.35ZM5.08 4.86l14.06 14.06a9.98 9.98 0 0 0 1.7-1.97L7.05 3.16c-.71.48-1.37 1.05-1.97 1.7ZM12 2c-1.29 0-2.53.24-3.67.69l13 13A10 10 0 0 0 12 2Z" />
      </svg>
    ),
  },
  {
    id: "notion",
    name: "Notion",
    tagline: "Read & update pages, wikis, specs and databases.",
    category: "design",
    keyLabel: "Integration Token",
    keyPlaceholder: "ntn_••••••••••••••••••••",
    docsUrl: "https://www.notion.so/profile/integrations",
    buildConfig: (key) => ({
      type: "local",
      command: ["npx", "-y", "@notionhq/notion-mcp-server"],
      environment: { NOTION_TOKEN: key },
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path
          d="M4.46 4.21c.72.58 1 .54 2.36.45l12.84-.78c.27 0 .05-.27-.04-.32l-2.14-1.54c-.54-.41-1.26-.86-2.63-.77L2.46 2.16c-.45.05-.54.27-.36.45l2.36 1.6ZM5.23 7.3v13.48c0 .73.36 1 1.18.95l14.08-.82c.82-.05.91-.54.91-1.13V6.39c0-.59-.23-.91-.73-.86l-14.7.86c-.55.05-.74.32-.74.91Zm13.94.73c.09.41 0 .82-.41.86l-.68.14v9.94c-.59.32-1.13.5-1.59.5-.73 0-.91-.23-1.45-.91l-4.45-7v6.77l1.41.32s0 .82-1.14.82l-3.13.18c-.09-.18 0-.64.32-.73l.82-.23V9.71l-1.14-.09c-.09-.41.14-1 .77-1.05l3.36-.22 4.63 7.09V9.16l-1.18-.14c-.09-.5.27-.86.73-.91l3.13-.08Z"
          fill="#111111"
        />
      </svg>
    ),
  },
  {
    id: "supabase",
    name: "Supabase",
    tagline: "Postgres queries, migrations, auth & edge functions.",
    category: "cloud",
    keyLabel: "Access Token",
    keyPlaceholder: "sbp_••••••••••••••••••••",
    docsUrl: "https://supabase.com/dashboard/account/tokens",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.supabase.com/mcp",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path
          d="M13.53 21.65c-.62.78-1.88.35-1.9-.65l-.22-14.6h9.86c1.79 0 2.79 2.06 1.68 3.47l-9.42 11.78Z"
          fill="#3ECF8E"
        />
        <path
          d="M10.47 2.35c.62-.78 1.88-.35 1.9.65l.22 14.6H2.73c-1.79 0-2.79-2.06-1.68-3.47L10.47 2.35Z"
          fill="#24B47E"
        />
      </svg>
    ),
  },
  {
    id: "stripe",
    name: "Stripe",
    tagline: "Payments, subscriptions, invoices & customer lookup.",
    category: "cloud",
    keyLabel: "Secret or Restricted Key",
    keyPlaceholder: "rk_live_••••••••••••••••",
    docsUrl: "https://dashboard.stripe.com/apikeys",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.stripe.com",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="5.5" fill="#635BFF" />
        <path
          d="M11.33 9.48c0-.66.54-.92 1.43-.92 1.28 0 2.9.39 4.18 1.08V5.71c-1.4-.56-2.79-.78-4.18-.78-3.42 0-5.7 1.79-5.7 4.77 0 4.66 6.41 3.92 6.41 5.93 0 .78-.68 1.03-1.63 1.03-1.41 0-3.22-.58-4.65-1.36v3.99c1.58.68 3.19.97 4.65.97 3.51 0 5.92-1.74 5.92-4.76-.01-5.03-6.43-4.14-6.43-6.02Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    id: "figma",
    name: "Figma",
    tagline: "Inspect frames, design tokens, styles & components.",
    category: "design",
    keyLabel: "Personal Access Token",
    keyPlaceholder: "figd_•••••••••••••••••••",
    docsUrl: "https://www.figma.com/developers/api#access-tokens",
    buildConfig: (key) => ({
      type: "local",
      command: ["npx", "-y", "figma-developer-mcp", "--stdio"],
      environment: { FIGMA_API_KEY: key },
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path d="M8.5 22a3.5 3.5 0 0 0 3.5-3.5V15H8.5a3.5 3.5 0 0 0 0 7Z" fill="#0ACF83" />
        <path d="M5 11.5A3.5 3.5 0 0 1 8.5 8H12v7H8.5A3.5 3.5 0 0 1 5 11.5Z" fill="#A259FF" />
        <path d="M5 4.5A3.5 3.5 0 0 1 8.5 1H12v7H8.5A3.5 3.5 0 0 1 5 4.5Z" fill="#F24E1E" />
        <path d="M12 1h3.5a3.5 3.5 0 0 1 0 7H12V1Z" fill="#FF7262" />
        <path d="M19 11.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z" fill="#1ABCFE" />
      </svg>
    ),
  },
  {
    id: "context7",
    name: "Context7",
    tagline: "Up-to-date docs & API examples for any library.",
    category: "developer",
    keyLabel: "API Key",
    keyPlaceholder: "ctx7sk_•••••••••••••••••",
    docsUrl: "https://context7.com/dashboard",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.context7.com/mcp",
      headers: { CONTEXT7_API_KEY: key },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="5.5" fill="#059669" />
        <path
          d="M7 7.5h10v2.3l-4.95 8.7H9.3l4.75-8.45H7V7.5Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    id: "vercel",
    name: "Vercel",
    tagline: "Deployments, build logs, projects & custom domains.",
    category: "cloud",
    keyLabel: "Access Token",
    keyPlaceholder: "vcp_••••••••••••••••••••",
    docsUrl: "https://vercel.com/account/tokens",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.vercel.com",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="#000000" aria-hidden="true">
        <path d="M12 3 22 20.5H2L12 3Z" />
      </svg>
    ),
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    tagline: "Workers, KV, R2 buckets, D1 databases & DNS.",
    category: "cloud",
    keyLabel: "API Token",
    keyPlaceholder: "cf_•••••••••••••••••••••",
    docsUrl: "https://dash.cloudflare.com/profile/api-tokens",
    buildConfig: (key) => ({
      type: "local",
      command: ["npx", "-y", "@cloudflare/mcp-server-cloudflare"],
      environment: { CLOUDFLARE_API_TOKEN: key },
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path
          d="M16.5 17.5H6.15a3.65 3.65 0 0 1-.48-7.27 5.25 5.25 0 0 1 10.17-1.26 3.7 3.7 0 0 1 3.55 3.71c0 .31-.04.62-.11.91a2.25 2.25 0 0 1-.63 3.91H16.5Z"
          fill="#F38020"
        />
        <path d="M18.4 13.5a2.4 2.4 0 0 1 2.2 3.35 2.35 2.35 0 0 1-2.1.65h-2.4l.7-3.4a2.4 2.4 0 0 1 1.6-.6Z" fill="#FAAE40" />
      </svg>
    ),
  },
  {
    id: "sentry",
    name: "Sentry",
    tagline: "Live error traces, stack frames, issues & releases.",
    category: "developer",
    keyLabel: "Auth Token",
    keyPlaceholder: "sntrys_•••••••••••••••••",
    docsUrl: "https://sentry.io/settings/account/api/auth-tokens/",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.sentry.dev/mcp",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="#362D59" aria-hidden="true">
        <path d="M13.28 3.66a1.48 1.48 0 0 0-2.56 0L2.2 18.42A1.48 1.48 0 0 0 3.48 20.6h3.58a.5.5 0 0 0 .5-.5c0-3.36-1.57-6.35-4.01-8.28l1.2-2.08a11.73 11.73 0 0 1 5.05 9.65v1.21h2.25v-1.21A14 14 0 0 0 5.93 7.72l1.25-2.17A16.25 16.25 0 0 1 14.3 19.4v1.2h6.22a1.48 1.48 0 0 0 1.28-2.18L13.28 3.66Z" />
      </svg>
    ),
  },
  {
    id: "exa",
    name: "Exa",
    tagline: "Neural web search, papers & real-time code context.",
    category: "search",
    keyLabel: "API Key",
    keyPlaceholder: "exa_••••••••••••••••••••",
    docsUrl: "https://dashboard.exa.ai/api-keys",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.exa.ai/mcp",
      headers: { "x-api-key": key },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="5.5" fill="#1F40ED" />
        <path d="M7.2 7h9.6v2.2h-7v1.8h6.1v2.1H9.8v1.9h7V17H7.2V7Z" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    tagline: "Crawl websites & convert live pages to clean markdown.",
    category: "search",
    keyLabel: "API Key",
    keyPlaceholder: "fc-•••••••••••••••••••••",
    docsUrl: "https://www.firecrawl.dev/app/api-keys",
    buildConfig: (key) => ({
      type: "local",
      command: ["npx", "-y", "firecrawl-mcp"],
      environment: { FIRECRAWL_API_KEY: key },
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path
          d="M12.7 2.2c.35 2.7-1.15 4.55-2.6 6.05-1.55 1.6-2.85 3.1-2.85 5.6 0 2.9 2.25 5.45 5.15 5.45 3.35 0 5.85-2.55 5.85-6.1 0-2.65-1.25-4.7-2.65-6.2-.15 1.45-.9 2.4-1.9 2.85.5-2.55.1-5.55-1-7.65Z"
          fill="#FF5C00"
        />
        <path
          d="M12.3 11.4c-.9 1.05-1.6 1.9-1.6 3.25 0 1.4 1.05 2.55 2.35 2.55 1.45 0 2.45-1.1 2.45-2.65 0-1.45-.85-2.45-1.7-3.15-.15.8-.7 1.35-1.5 1.45Z"
          fill="#FFD04C"
        />
      </svg>
    ),
  },
  {
    id: "brave-search",
    name: "Brave Search",
    tagline: "Fast, private web & local search results.",
    category: "search",
    keyLabel: "API Key",
    keyPlaceholder: "BSA•••••••••••••••••••••",
    docsUrl: "https://api.search.brave.com/app/keys",
    buildConfig: (key) => ({
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-brave-search"],
      environment: { BRAVE_API_KEY: key },
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path
          d="m19.6 5.6-1.5-2.4-3.2.6L12 2.4 9.1 3.8l-3.2-.6-1.5 2.4-1.6 1.6 1.5 7.9c.4 2.1 1.7 3.9 3.6 5L12 22l4.1-1.9c1.9-1.1 3.2-2.9 3.6-5l1.5-7.9-1.6-1.6Z"
          fill="#FB542B"
        />
        <path
          d="m12 6.4-4.2 2.1.8 4.4 3.4 2.2 3.4-2.2.8-4.4L12 6.4Zm0 10.6-2.5-1.6 2.5 3.1 2.5-3.1L12 17Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    id: "tavily",
    name: "Tavily",
    tagline: "AI-native real-time web research & extraction.",
    category: "search",
    keyLabel: "API Key",
    keyPlaceholder: "tvly-•••••••••••••••••••",
    docsUrl: "https://app.tavily.com/home",
    buildConfig: (key) => ({
      type: "remote",
      url: "https://mcp.tavily.com/mcp/",
      headers: { Authorization: `Bearer ${key}` },
      oauth: false,
      enabled: true,
    }),
    logo: () => (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="5.5" fill="#0F172A" />
        <path d="M5.5 8h13v2.5h-5.2v7.5h-2.6v-7.5H5.5V8Z" fill="#38BDF8" />
        <circle cx="17.2" cy="16.2" r="2" fill="#F59E0B" />
      </svg>
    ),
  },
]
