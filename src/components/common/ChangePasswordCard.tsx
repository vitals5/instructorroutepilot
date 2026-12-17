import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { apiChangePassword } from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import { SectionCard } from './UiChrome';
import { useI18n } from '../../store/I18nContext';

export const ChangePasswordCard: React.FC = () => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      pushToast('error', 'Das neue Passwort muss mindestens 10 Zeichen lang sein.');
      return;
    }
    if (newPassword !== confirmPassword) {
      pushToast('error', 'Die beiden neuen Passwörter stimmen nicht überein.');
      return;
    }
    setSaving(true);
    try {
      await apiChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast('success', 'Passwort erfolgreich geändert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Passwort konnte nicht geändert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      tone="slate"
      icon={<KeyRound className="h-4.5 w-4.5" />}
      title={tr('Passwort ändern')}
      subtitle={tr('Mindestens 10 Zeichen. Gilt ab dem nächsten Login.')}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            {tr('Aktuelles Passwort')}</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            {tr('Neues Passwort')}</label>
          <input
            type="password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            {tr('Wiederholen')}</label>
          <input
            type="password"
            required
            minLength={10}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? tr('Speichere…') : tr('Passwort aktualisieren')}
          </button>
        </div>
      </form>
    </SectionCard>
  );
};
