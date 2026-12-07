import React, { useMemo, useRef, useState } from 'react';
import { Download, Plus, Search, Trash2, Upload } from 'lucide-react';
import { ClientContact } from '../types/insurance';
import {
  exportContactsExcel,
  importContactsExcel,
  isValidEmail,
} from '../utils/excelParser';

interface ContactsTabProps {
  contacts: ClientContact[];
  onAddContact: (nome: string, email: string) => void;
  onImportContacts: (entries: Array<{ nome: string; email: string }>) => void;
  onDeleteContact: (id: string) => void;
}

export const ContactsTab: React.FC<ContactsTabProps> = ({
  contacts,
  onAddContact,
  onImportContacts,
  onDeleteContact,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)
    );
  }, [contacts, search]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || !isValidEmail(email)) {
      setFeedback('Indique um nome de cliente e um endereço de email válido.');
      return;
    }
    onAddContact(nome.trim(), email.trim());
    setNome('');
    setEmail('');
    setFeedback('Contacto guardado e associado automaticamente aos próximos ficheiros Excel.');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = await importContactsExcel(file);
      if (imported.length === 0) {
        setFeedback('Não foram encontrados contactos válidos (colunas Nome e Email).');
      } else {
        onImportContacts(imported);
        setFeedback(`${imported.length} contactos importados com sucesso.`);
      }
    } catch {
      setFeedback('Erro ao ler o ficheiro de contactos.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Base de Contactos de Clientes
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              Quando o Excel da seguradora não inclui emails, a aplicação cruza automaticamente o
              nome do cliente com esta lista guardada no dispositivo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 min-h-[42px] text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-4 w-4 text-blue-700" aria-hidden="true" />
              <span>Importar Excel</span>
            </button>
            <button
              type="button"
              disabled={contacts.length === 0}
              onClick={() => exportContactsExcel(contacts)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 min-h-[42px] text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <span>Exportar Excel</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleImport}
              className="hidden"
            />
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-5 pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3"
        >
          <input
            type="text"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Nome do Cliente (como aparece no Excel)"
            className="md:col-span-5 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="email@cliente.pt"
            className="md:col-span-5 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            className="md:col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Guardar</span>
          </button>
        </form>

        {feedback && (
          <p className="mt-3 text-xs font-medium text-blue-700">{feedback}</p>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm font-semibold text-slate-900">
            Contactos guardados{' '}
            <span className="font-mono text-slate-500 font-normal">({contacts.length})</span>
          </div>
          <div className="relative w-full sm:w-72">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Procurar nome ou email..."
              className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {contacts.length === 0
              ? 'Ainda não tem contactos guardados. Sempre que escrever um email na aba Importar, ele é guardado aqui automaticamente.'
              : 'Nenhum contacto encontrado para esta pesquisa.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((contact) => (
              <div
                key={contact.id}
                className="px-4 sm:px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {contact.nome}
                  </div>
                  <div className="font-mono text-xs text-slate-600 truncate">
                    {contact.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteContact(contact.id)}
                  aria-label={`Remover ${contact.nome}`}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
