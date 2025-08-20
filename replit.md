# Overview

Degen Side Bot is a production-quality crypto trading bot dashboard built with React and TypeScript. The application provides a comprehensive interface for monitoring and controlling an automated trading system that focuses on "shitcoin-mode" micro-profit trading across multiple blockchain networks. The system features real-time data visualization, risk management controls, pair exploration, analytics, and activity logging with a mock-first development approach that can seamlessly transition to real backend APIs.

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Frontend Architecture
The application uses a modern React 18 + TypeScript + Vite stack with a component-based architecture. The UI is built using TailwindCSS for styling with Radix UI primitives for accessible components. State management is handled through Zustand for global state and React Query for server state management and caching. The routing system uses Wouter for lightweight client-side navigation.

## Mock-First Development Pattern
The system implements a dual-layer API architecture with a complete mock API layer for development. A single configuration flag (`DATASOURCE: 'MOCK' | 'REAL'`) switches between mock and real backend implementations. This allows for rapid frontend development without backend dependencies while maintaining production-ready API contracts.

## Real-time Data Flow
Live updates are handled through WebSocket connections for streaming trading events, pair metrics, and bot state changes. The system maintains real-time KPI updates, activity logs, and pair status information through a combination of polling (React Query) and WebSocket streaming.

## State Management Strategy
- **Zustand stores** handle persistent user preferences (settings, risk configuration, watchlists)
- **React Query** manages server state, caching, and data synchronization
- **Local persistence** saves user configurations and settings to localStorage
- **Real-time subscriptions** update live data through WebSocket connections

## Component Design System
The UI follows a modular component architecture with reusable primitives for data tables, charts, status indicators, and forms. Components are designed to be responsive and accessible, with consistent theming and dark mode support. The design system includes specialized trading-focused components like sparklines, heatmaps, and status chips.

## Data Visualization
Charts and analytics use Recharts for performance visualizations including PnL tracking, win-rate analysis, and trading heatmaps. The system includes custom components for trading-specific visualizations like order book depth, spread indicators, and inventory tracking.

# External Dependencies

## Core Framework Dependencies
- **React 18** with TypeScript for the frontend framework
- **Vite** as the build tool and development server
- **TailwindCSS + Radix UI** for styling and accessible UI primitives
- **Wouter** for lightweight client-side routing

## State and Data Management
- **Zustand** for global state management with persistence
- **React Query** for server state management and caching
- **React Hook Form + Zod** for form handling and validation

## UI and Visualization
- **Lucide React** for consistent iconography
- **Recharts** for data visualization and charting
- **date-fns** for date manipulation and formatting

## Backend Integration
- **Express.js** server with TypeScript for API layer
- **WebSocket (ws)** for real-time data streaming
- **Drizzle ORM** with PostgreSQL support for database operations
- **Neon Database** as the PostgreSQL provider

## Development and Testing
- **Vitest + React Testing Library** for testing
- **ESLint + Prettier** for code quality and formatting
- **Replit integration** for development environment support

## API Integrations
- **Dexscreener API** for cryptocurrency pair data and market information
- **Mock API layer** for development with production-ready contracts
- **WebSocket streaming** for real-time trading updates and notifications