import type { NextConfig } from "next";

export default {
  // Next soll keine AGENTS.md ins Projekt schreiben
  agentRules: false,
  experimental: { agentUpgrade: false },
} satisfies NextConfig;
