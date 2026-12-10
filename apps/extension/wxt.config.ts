import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAh7dyfIsSttx5YvhSIZa3ip65nvA/Smvr0+ucLxZjKcRwl8qAsc8tObthwSQlj8kKl/VQiVCZiXVHZWxqjIWF7kqycP5knax4ahSk0pQ3XVVJFUWtNxW2QCeYW6/44I6VG5yVa3R2QlgZP6jFRCKkaDhtdMdq3/mOOU2zM0I8zvTVyJbJzlQL8QkFfgui1R5nX1/Sc1SZKtV2e1pvCz4DvV9zFh3ihzev2p0GZLBzVx28AuRpi+WyUgAkmSQ0N0FouwJSTs6w1ykHyw/zzyHdRfhUGAR5ubn3+bRRE3Z2U+C8gHX3OGvLSusYv06L7+/wN6aE3SnFBJXNCNcELx31NQIDAQAB",
    name: "Cliphy",
    description: "Queue YouTube videos and get AI-powered summaries",
    version: "1.2.0",
    // "activeTab" has no install warning, so adding it doesn't re-prompt existing
    // users. It lets ⌘⇧S read and toast the current page without broad host access.
    permissions: [
      "storage",
      "alarms",
      "tabs",
      "identity",
      "contextMenus",
      "sidePanel",
      "favicon",
      "activeTab",
    ],
    // Requested at runtime, never at install. Adding "history" to `permissions`
    // would raise the install warning level, and Chrome DISABLES an
    // auto-updated extension until every existing user re-accepts — which
    // would silently switch Cliphy off for the whole install base.
    // "scripting" + <all_urls> power the Tabs view's optional "Organize by page
    // content" toggle — requested from that toggle, never at install.
    optional_permissions: ["history", "scripting"],
    optional_host_permissions: ["<all_urls>"],
    commands: {
      "open-tabs-view": {
        suggested_key: {
          default: "Ctrl+Shift+K",
          mac: "Command+Shift+K",
        },
        description: "Open Cliphy Tabs",
      },
      "save-page": {
        suggested_key: {
          default: "Ctrl+Shift+S",
          mac: "Command+Shift+S",
        },
        description: "Save this page to Cliphy",
      },
      "pin-page": {
        suggested_key: {
          default: "Ctrl+Shift+P",
          mac: "Command+Shift+P",
        },
        description: "Pin this page to Cliphy",
      },
    },
    icons: {
      128: "icons/icon-128.png",
    },
    action: {
      default_icon: {
        128: "icons/icon-128.png",
      },
    },
    chrome_url_overrides: {
      newtab: "newtab.html",
    },
    host_permissions: ["https://www.youtube.com/*"],
    web_accessible_resources: [
      {
        resources: ["icons/icon-128.png"],
        matches: ["https://www.youtube.com/*"],
      },
      {
        // Chrome's own favicon cache, used by the new tab tile strip. Renders
        // tile icons with no network request and no third-party leak.
        resources: ["_favicon/*"],
        matches: ["<all_urls>"],
        extension_ids: [],
      },
    ],
  },
});
