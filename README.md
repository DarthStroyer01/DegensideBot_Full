# Degen Side Bot - Trading Dashboard & Backend

A production-ready Node.js (TypeScript) backend with Express, WS/SSE, Drizzle ORM, and Jest, serving a React+TS frontend with comprehensive mock APIs, real-time updates, and professional trading interface.

## Features

### 🎯 Core Functionality
- **Real-time Dashboard** - Live KPI cards, trading panel, and activity stream
- **Pair Explorer** - Dexscreener-style filtering and search with trading controls
- **Bot Controls** - Comprehensive risk management and guardrail configuration
- **Analytics** - Performance heatmaps, win-rate charts, and auto-suggestions
- **Activity Logs** - Real-time event streaming with filtering and CSV export
- **Wallet Management** - Multi-chain balance display with sandbox mode
- **Settings** - Full configuration management for APIs and UI preferences

### 🛠 Technical Stack
- **Frontend**: React 18 + TypeScript + Vite
- **Styling**: TailwindCSS + Headless UI + Radix Primitives
- **State Management**: Zustand + React Query
- **Forms**: React Hook Form + Zod validation
- **Charts**: Recharts for data visualization
- **Icons**: Lucide React
- **Routing**: Wouter
- **Testing**: Vitest + React Testing Library

### 🔧 Architecture
- **Mock-First Development** - Complete mock API layer for development
- **Swappable Backend** - Single config flag to switch from mock to real APIs
- **Type-Safe** - Comprehensive TypeScript definitions throughout
- **Responsive Design** - Mobile-first with dark theme by default
- **Real-time Updates** - WebSocket integration for live data
- **Persistent Storage** - Settings and risk configuration saved locally

## Quick Start

### Prerequisites
- Node.js 18+ 
- npm or yarn

### Development Setup

1. **Clone and install dependencies**
   ```bash
   npm install
   ```

2. **Set up environment variables**
   ```bash
   cp .env.example .env
   ```

3. **Start development server**
   ```bash
   pnpm dev
   ```

### Backend Quickstart

1. Copy `.env.example` to `.env` and fill values
2. Run DB migrations: `pnpm db:push`
3. Start dev API: `pnpm dev`
4. Health: GET `/api/health`
5. WS: `/api/ws` | SSE: `/api/stream`
   