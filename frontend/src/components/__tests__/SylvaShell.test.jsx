import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider, useTheme } from '../../context/ThemeContext';
import Sidebar from '../Sidebar';
import CommandPalette from '../CommandPalette';
import api from '../../services/api';

const mockNavigate = vi.fn();
let mockPathname = '/';
let mockAuthState = {
  isAdmin: true,
  user: { first_name: 'Abhishek', last_name: 'Admin', email: 'admin@talentops.ai' },
};

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, onClick, ...props }) => (
    <a
      href={to}
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
      }}
      {...props}
    >
      {children}
    </a>
  ),
  useLocation: () => ({ pathname: mockPathname }),
  useNavigate: () => mockNavigate,
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../../services/api', () => ({
  default: { get: vi.fn() },
  clearStoredToken: vi.fn(),
}));

function ThemeProbe() {
  const { theme, toggleTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-value">{theme}</span>
      <button type="button" onClick={toggleTheme}>
        Toggle Theme
      </button>
      <button type="button" onClick={() => setTheme('system')}>
        System Theme
      </button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  mockPathname = '/';
  mockNavigate.mockReset();
  mockAuthState = {
    isAdmin: true,
    user: { first_name: 'Abhishek', last_name: 'Admin', email: 'admin@talentops.ai' },
  };
  api.get.mockReset();
  api.get.mockResolvedValue({ data: { count: 2 } });

  document.documentElement.removeAttribute('data-theme');
  document.documentElement.classList.remove('dark', 'light');

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: query.includes('dark'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
});

describe('ThemeProvider', () => {
  it('toggles between Smoked Glass (dark) and Milk Glass (light) and persists to localStorage', () => {
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(screen.getByText('Toggle Theme'));

    expect(screen.getByTestId('theme-value')).toHaveTextContent('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(localStorage.getItem('theme')).toBe('light');

    fireEvent.click(screen.getByText('System Theme'));
    expect(screen.getByTestId('theme-value')).toHaveTextContent('dark');
  });

  it('restores previously persisted light theme across remounts', () => {
    localStorage.setItem('theme', 'light');
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );
    expect(screen.getByTestId('theme-value')).toHaveTextContent('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});

describe('Sidebar', () => {
  it('renders expanded Sylva sidebar with Desktop Scout v2.14.7 badge and admin console links', async () => {
    const onToggleCollapse = vi.fn();
    const { rerender } = render(
      <ThemeProvider>
        <Sidebar collapsed={false} onToggleCollapse={onToggleCollapse} activeSpace="recruiting" />
      </ThemeProvider>
    );

    expect(screen.getByRole('complementary', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByText('TalentOps')).toBeInTheDocument();
    expect(screen.getByText('v2.14.7')).toBeInTheDocument();
    expect(screen.getByText('Ops Console')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Recruiters/i })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /^Candidates$/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);

    mockPathname = '/candidates';
    rerender(
      <ThemeProvider>
        <Sidebar collapsed={false} onToggleCollapse={onToggleCollapse} activeSpace="recruiting" />
      </ThemeProvider>
    );
    expect(screen.getByRole('link', { name: /Recruiters/i })).toHaveClass('is-active');

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/admin/devices/pending/count');
    });
  });

  it('hides admin workspaces/navigation for standard users and supports compact dock mode', () => {
    mockAuthState = {
      isAdmin: false,
      user: { first_name: 'Standard', last_name: 'User', email: 'user@talentops.ai' },
    };
    const onToggleCollapse = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <Sidebar collapsed={false} onToggleCollapse={onToggleCollapse} />
      </ThemeProvider>
    );
    expect(screen.queryByText('Ops Console')).not.toBeInTheDocument();
    expect(screen.queryByText('Admin Settings')).not.toBeInTheDocument();

    rerender(
      <ThemeProvider>
        <Sidebar collapsed={true} onToggleCollapse={onToggleCollapse} />
      </ThemeProvider>
    );

    expect(screen.getByRole('complementary', { name: 'Compact navigation dock' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
  });

  it('closes the mobile drawer when Escape is pressed', async () => {
    const onCloseMobile = vi.fn();
    render(
      <ThemeProvider>
        <Sidebar collapsed={true} mobileOpen={true} onCloseMobile={onCloseMobile} />
      </ThemeProvider>
    );

    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/admin/devices/pending/count'));
    expect(screen.getByRole('complementary', { name: 'Primary navigation' })).toHaveClass('is-mobile-open');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseMobile).toHaveBeenCalledTimes(1);
  });
});

describe('CommandPalette', () => {
  it('opens on Ctrl+K, filters commands, dispatches sidebar toggle, and closes on Escape', () => {
    const onToggleSidebar = vi.fn();
    window.addEventListener('talentops:toggle-sidebar', onToggleSidebar);

    render(
      <ThemeProvider>
        <CommandPalette />
      </ThemeProvider>
    );

    expect(screen.queryByRole('dialog', { name: 'Global Command Palette' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Global Command Palette' })).toBeInTheDocument();

    const input = screen.getByLabelText('Command palette search');
    fireEvent.change(input, { target: { value: 'Compact Dock' } });
    expect(screen.getByText('Toggle Sidebar / Compact Dock')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Toggle Sidebar / Compact Dock'));
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Global Command Palette' })).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent('talentops:open-command-palette'));
    });
    expect(screen.getByRole('dialog', { name: 'Global Command Palette' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Global Command Palette' })).not.toBeInTheDocument();

    window.removeEventListener('talentops:toggle-sidebar', onToggleSidebar);
  });

  it('queries live recruiter & company results when typing 2+ characters', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/recruiters/search') {
        return Promise.resolve({
          data: [{ recruiter_id: 42, recruiter_name: 'Jane Doe', title: 'Technical Recruiter', company_name: 'Acme' }],
        });
      }
      if (url === '/analytics/companies-search') {
        return Promise.resolve({
          data: [{ company_id: 9, company_name: 'Acme Corp', recruiter_count: 14 }],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <ThemeProvider>
        <CommandPalette />
      </ThemeProvider>
    );

    act(() => {
      window.dispatchEvent(new CustomEvent('talentops:open-command-palette'));
    });

    const input = screen.getByLabelText('Command palette search');
    fireEvent.change(input, { target: { value: 'Ac' } });

    await waitFor(() => {
      expect(screen.getByText('Jane Doe')).toBeInTheDocument();
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Jane Doe'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/recruiters/42' });
  });
});

describe('Sylva Design Token Integrity', () => {
  it('defines every var(--...) CSS variable used across frontend/src and keeps dark/light token symmetry', () => {
    const srcRoot = path.resolve(__dirname, '..', '..');
    const walk = (dir) => {
      const files = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
          files.push(...walk(full));
        } else if (/\.(css|jsx?|tsx?)$/.test(entry.name)) {
          files.push(full);
        }
      }
      return files;
    };

    const allFiles = walk(srcRoot);
    const defined = new Set();
    const used = new Set();
    for (const file of allFiles) {
      const text = fs.readFileSync(file, 'utf8');
      if (file.endsWith('.css')) {
        for (const match of text.matchAll(/(--[a-zA-Z0-9-_]+)\s*:/g)) {
          defined.add(match[1]);
        }
      }
      for (const match of text.matchAll(/var\(\s*(--[a-zA-Z0-9-_]+)/g)) {
        used.add(match[1]);
      }
    }

    const undefinedVars = [...used].filter((token) => !defined.has(token));
    expect(undefinedVars).toEqual([]);

    const tokensCss = fs.readFileSync(path.join(srcRoot, 'styles', 'sylva_tokens.css'), 'utf8');
    const darkIdx = tokensCss.indexOf('DARK MODE');
    const lightIdx = tokensCss.indexOf('LIGHT MODE');
    const sharedRoot = tokensCss.slice(0, darkIdx);
    const darkBlock = tokensCss.slice(darkIdx, lightIdx);
    const lightBlock = tokensCss.slice(lightIdx);

    const sharedVars = new Set([...sharedRoot.matchAll(/(--[a-zA-Z0-9-_]+)\s*:/g)].map((m) => m[1]));
    const darkVars = new Set([...darkBlock.matchAll(/(--[a-zA-Z0-9-_]+)\s*:/g)].map((m) => m[1]));
    const lightVars = new Set([...lightBlock.matchAll(/(--[a-zA-Z0-9-_]+)\s*:/g)].map((m) => m[1]));

    const missingInLight = [...darkVars].filter((v) => !lightVars.has(v) && !sharedVars.has(v));
    const missingInDark = [...lightVars].filter((v) => !darkVars.has(v) && !sharedVars.has(v));
    expect(missingInLight).toEqual([]);
    expect(missingInDark).toEqual([]);
  });
});
