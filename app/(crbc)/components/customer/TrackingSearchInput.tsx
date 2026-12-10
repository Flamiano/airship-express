"use client"

import { useState } from "react"
import { Search } from "lucide-react"
import { Input } from "./PortalUI"

export interface TrackingSearchInputProps {
  placeholder?: string
  onSearch?: (trackingNumber: string) => void
  disabled?: boolean
}

export function TrackingSearchInput({
  placeholder = "Enter tracking number (e.g. PKG-2026-000123)",
  onSearch,
  disabled = false,
}: TrackingSearchInputProps) {
  const [value, setValue] = useState("")

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmed = value.trim()
    if (!trimmed || !onSearch) return
    onSearch(trimmed)
  }

  return (
    <form onSubmit={handleSubmit} className="flex gap-2">
      <Input
        aria-label="Tracking number"
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={disabled}
        className="flex-1 min-w-0"
      />
      <button
        type="submit"
        disabled={disabled || !value.trim() || !onSearch}
        title={
          onSearch
            ? undefined
            : "Tracking search requires a Freight Ops tracking-by-number endpoint."
        }
        className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Search size={14} />
        <span className="ml-1">Track</span>
      </button>
    </form>
  )
}
