"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";

type NoticeValue = string | null | boolean;

export function useAutoDismissNotice<T extends NoticeValue>(
  notice: T,
  setNotice: Dispatch<SetStateAction<T>>,
  clearValue: T,
  delayMs = 5000
) {
  useEffect(() => {
    if (notice === null || notice === "" || notice === false) return;
    const timer = window.setTimeout(() => {
      setNotice((current) => current === notice ? clearValue : current);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [notice, setNotice, clearValue, delayMs]);
}
