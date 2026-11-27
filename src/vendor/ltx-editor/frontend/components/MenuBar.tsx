import React, { useState, useRef, useEffect, useMemo } from 'react'
import { Search } from 'lucide-react'

// --- Types ---

export interface MenuItem {
  id: string
  label: string
  shortcut?: string
  action?: () => void
  disabled?: boolean
  separator?: boolean  // renders a divider line
  submenu?: MenuItem[]
}

export interface MenuDefinition {
  id: string
  label: string
  items: MenuItem[]
}

interface MenuBarProps {
  menus: MenuDefinition[]
  rightContent?: React.ReactNode
  /** Story Town: override the bar chrome when the menu is merged into the host app header. */
  className?: string
}

// --- Component ---

export function MenuBar({ menus, rightContent, className }: MenuBarProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [hoverMenuId, setHoverMenuId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [highlightedResult, setHighlightedResult] = useState(0)
  const menuBarRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // The active open menu (follow hover once a menu is open)
  const activeMenuId = openMenuId ? (hoverMenuId || openMenuId) : null

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenuId(null)
        setHoverMenuId(null)
      }
    }
    if (openMenuId) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [openMenuId])

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null)
        setHoverMenuId(null)
        setSearchQuery('')
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [])

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return []
    const results: { menuLabel: string; item: MenuItem }[] = []
    for (const menu of menus) {
      for (const item of menu.items) {
        if (item.separator) continue
        if (item.label.toLowerCase().includes(query)) {
          results.push({ menuLabel: menu.label, item })
        }
        if (item.submenu) {
          for (const sub of item.submenu) {
            if (sub.separator) continue
            if (sub.label.toLowerCase().includes(query)) {
              results.push({ menuLabel: `${menu.label} > ${item.label}`, item: sub })
            }
          }
        }
      }
    }
    return results
  }, [menus, searchQuery])

  useEffect(() => {
    setHighlightedResult(prev => {
      if (searchResults.length === 0) return 0
      return Math.min(prev, searchResults.length - 1)
    })
  }, [searchResults.length])

  const handleItemClick = (item: MenuItem) => {
    if (item.disabled || !item.action) return
    item.action()
    setOpenMenuId(null)
    setHoverMenuId(null)
  }

  const handleSearchResultClick = (item: MenuItem) => {
    if (item.disabled || !item.action) return
    item.action()
    setSearchQuery('')
    setOpenMenuId(null)
    setHoverMenuId(null)
  }

  // Handle search keyboard navigation
  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightedResult(prev => Math.min(prev + 1, searchResults.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightedResult(prev => Math.max(prev - 1, 0))
    } else if (e.key === 'Enter' && searchResults[highlightedResult]) {
      e.preventDefault()
      handleSearchResultClick(searchResults[highlightedResult].item)
    }
  }

  const renderMenuItem = (item: MenuItem, index: number) => {
    // KEEP-2c (t_b941c51b): this dropdown was hard-coded zinc-* Tailwind utilities with no
    // theme awareness — a BLACK menu in light theme. Switched to the --mbm-* tokens added to
    // muybridge-nodes.css (dark value = the exact zinc hex each class used before — LAW 1 —
    // light value = the Daylight Slate recipe already in the app, no new palette).
    if (item.separator) {
      return <div key={`sep-${index}`} className="h-px bg-[var(--mbm-border)] my-1 mx-2" />
    }

    return (
      <button
        key={item.id}
        onClick={() => handleItemClick(item)}
        disabled={item.disabled}
        // NO transition: every menu in the app (top bar, clip right-click, Add Node) uses the
        // same instantaneous st-sel-item highlight. A fade here is the "trail of half-lit rows".
        className={`w-full flex items-center justify-between px-3 py-1.5 text-left text-[13px] ${
          item.disabled
            ? 'text-[var(--mbm-text-disabled)] cursor-not-allowed'
            : 'text-[var(--mbm-text-item)] st-sel-item'
        }`}
      >
        <span>{item.label}</span>
        {item.shortcut && (
          <span className={`ml-8 text-[11px] ${item.disabled ? 'text-[var(--mbm-text-disabled2)]' : 'text-[var(--mbm-text-faint)]'}`}>
            {item.shortcut}
          </span>
        )}
      </button>
    )
  }

  return (
    <div ref={menuBarRef} className={className ?? "flex items-center bg-[var(--mbm-bg)] border-b border-[var(--mbm-border)] select-none relative z-[60]"}>
      <div className="flex items-center flex-1">
      {menus.map(menu => {
        const isActive = activeMenuId === menu.id
        const isHelpMenu = menu.id === 'help'

        return (
          <div key={menu.id} className="relative">
            <button
              onMouseDown={() => {
                if (openMenuId === menu.id) {
                  setOpenMenuId(null)
                  setHoverMenuId(null)
                } else {
                  setOpenMenuId(menu.id)
                  setHoverMenuId(null)
                  if (isHelpMenu) {
                    setTimeout(() => searchInputRef.current?.focus(), 50)
                  }
                }
              }}
              onMouseEnter={() => {
                if (openMenuId) setHoverMenuId(menu.id)
              }}
              className={`px-3 py-1.5 text-[13px] font-medium transition-colors ${
                isActive
                  ? 'bg-[var(--mbm-bg2)] text-[var(--mbm-text)]'
                  : 'text-[var(--mbm-text-muted)] hover:text-[var(--mbm-text-item)]'
              }`}
            >
              {menu.label}
            </button>

            {/* Dropdown */}
            {isActive && (
              <div className="absolute top-full left-0 min-w-[240px] bg-[var(--mbm-bg)] border border-[var(--mbm-border)] rounded-b-lg shadow-xl shadow-black/50 py-1 z-[60]">
                {/* Help menu has search */}
                {isHelpMenu && (
                  <div className="px-2 py-1.5 border-b border-[var(--mbm-border)]">
                    <div className="flex items-center gap-2 bg-[var(--mbm-bg2)] rounded px-2 py-1">
                      <Search className="h-3.5 w-3.5 text-[var(--mbm-text-faint)] flex-shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        placeholder="Search menus..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        className="flex-1 bg-transparent text-[13px] text-[var(--mbm-text)] placeholder-[var(--mbm-text-faint)] outline-none"
                        autoFocus
                      />
                    </div>
                    {/* Search results */}
                    {searchQuery && (
                      <div className="mt-1 max-h-48 overflow-y-auto">
                        {searchResults.length === 0 ? (
                          <div className="text-[12px] text-[var(--mbm-text-faint)] px-2 py-2 text-center">No results</div>
                        ) : (
                          searchResults.map((result, i) => (
                            <button
                              key={`${result.item.id}-${i}`}
                              onClick={() => handleSearchResultClick(result.item)}
                              // Menu rows use the ONE selection style (no transition, no fade trail).
                              className={`w-full flex items-center justify-between px-2 py-1.5 text-left text-[12px] ${
                                i === highlightedResult
                                  ? 'st-sel-on'
                                  : 'text-[var(--mbm-text-sec)] st-sel-item'
                              }`}
                            >
                              <div>
                                <span>{result.item.label}</span>
                                <span className="text-[10px] text-[var(--mbm-text-faint)] ml-2">{result.menuLabel}</span>
                              </div>
                              {result.item.shortcut && (
                                <span className="text-[10px] text-[var(--mbm-text-faint)]">{result.item.shortcut}</span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Regular menu items */}
                {menu.items.map((item, i) => renderMenuItem(item, i))}
              </div>
            )}
          </div>
        )
      })}
      </div>
      {rightContent && (
        <div className="flex items-center mr-2">
          {rightContent}
        </div>
      )}
    </div>
  )
}
