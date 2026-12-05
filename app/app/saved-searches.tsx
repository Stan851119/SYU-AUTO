"use client";

import { useEffect, useState } from "react";
import {
  addSavedSearch,
  describeSavedSearch,
  encodeSavedSearches,
  MAX_SAVED_SEARCHES,
  readSavedSearches,
  removeSavedSearch,
  SAVED_SEARCHES_STORAGE_KEY,
  searchFilterKey,
  type SearchFilters,
} from "../lib/saved-searches";

const unavailable = "Не можем да използваме локалното хранилище на този браузър.";

export function SavedSearches({ filters, onApply }: {
  filters: SearchFilters;
  onApply: (next: SearchFilters) => void;
}) {
  const [searches, setSearches] = useState<SearchFilters[]>([]);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const load = () => {
      try {
        setSearches(readSavedSearches(window.localStorage.getItem(SAVED_SEARCHES_STORAGE_KEY)));
        setReady(true);
      } catch {
        setReady(false);
        setNotice(unavailable);
      }
    };
    load();
    const refresh = (event: StorageEvent) => {
      if (event.key === SAVED_SEARCHES_STORAGE_KEY || event.key === null) load();
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  function save() {
    try {
      const current = readSavedSearches(window.localStorage.getItem(SAVED_SEARCHES_STORAGE_KEY));
      const result = addSavedSearch(current, filters);
      if (result.status !== "saved") {
        setSearches(current);
        setNotice({
          duplicate: "Тези филтри вече са запазени.",
          empty: "Избери поне един филтър, преди да запазиш търсенето.",
          invalid: "Провери стойностите и диапазоните на филтрите.",
          limit: `Можеш да запазиш до ${MAX_SAVED_SEARCHES} търсения. Изтрий някое, за да добавиш ново.`,
        }[result.status]);
        return;
      }
      window.localStorage.setItem(SAVED_SEARCHES_STORAGE_KEY, encodeSavedSearches(result.searches));
      setSearches(result.searches);
      setNotice("Търсенето е запазено.");
    } catch {
      setNotice(unavailable);
    }
  }

  function remove(search: SearchFilters) {
    try {
      const current = readSavedSearches(window.localStorage.getItem(SAVED_SEARCHES_STORAGE_KEY));
      const next = removeSavedSearch(current, search);
      if (next.length) {
        window.localStorage.setItem(SAVED_SEARCHES_STORAGE_KEY, encodeSavedSearches(next));
      } else {
        window.localStorage.removeItem(SAVED_SEARCHES_STORAGE_KEY);
      }
      setSearches(next);
      setNotice("Търсенето е изтрито.");
    } catch {
      setNotice(unavailable);
    }
  }

  return <section className="saved-searches" aria-label="Запазени търсения">
    <div className="saved-searches-header">
      <div>
        <h2>Запазени търсения</h2>
        <p>Само в този браузър, без профил.</p>
      </div>
      <button type="button" className="text-link saved-searches-save" disabled={!ready} onClick={save}>Запази търсенето</button>
    </div>
    {searches.length > 0 && <ul className="saved-searches-list">
      {searches.map((search) => {
        const { title, details } = describeSavedSearch(search);
        const description = details ? `${title}, ${details}` : title;
        return <li key={searchFilterKey(search)} className="saved-searches-item">
          <div className="saved-searches-label"><strong>{title}</strong>{details && <small>{details}</small>}</div>
          <div className="saved-searches-actions">
            <button type="button" className="text-link" aria-label={`Приложи: ${description}`}
              onClick={() => { onApply({ ...search }); setNotice("Филтрите са приложени."); }}>Приложи</button>
            <button type="button" className="text-link" aria-label={`Изтрий: ${description}`} onClick={() => remove(search)}>Изтрий</button>
          </div>
        </li>;
      })}
    </ul>}
    <div className="saved-searches-notice" role="status">{notice}</div>
  </section>;
}
