import React, { useState } from 'react';
import { Building2, Check, Plus, Save } from 'lucide-react';
import { studyHrApi } from '../../services/studyHrApi';
import {
  Field,
  HrModal,
  Panel,
  SectionHeader,
  btnPrimary,
  btnSecondary,
  inputCls,
} from './StudyHrUi';
import type { StudyHrOrganization, StudyHrWorkspacePayload } from './types';

interface AxioSettingsViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  organizations: StudyHrOrganization[];
  onSelectOrganization: (orgId: string) => void;
  onRefresh: () => Promise<void>;
  onReloadOrganizations: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const CURRENCIES = ['XOF', 'XAF', 'EUR', 'USD', 'MAD', 'GNF', 'CDF', 'CAD'];

export const AxioSettingsView: React.FC<AxioSettingsViewProps> = ({
  tenantId,
  workspace,
  organizations,
  onSelectOrganization,
  onRefresh,
  onReloadOrganizations,
  onNotify,
}) => {
  const org = workspace.organization;
  const [name, setName] = useState(org.name);
  const [legalName, setLegalName] = useState(org.legalName || '');
  const [country, setCountry] = useState(org.country || "Côte d'Ivoire");
  const [currency, setCurrency] = useState(org.currency || 'XOF');
  const [matriculePrefix, setMatriculePrefix] = useState(org.matriculePrefix || 'EMP');
  const [saving, setSaving] = useState(false);

  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgCountry, setNewOrgCountry] = useState("Côte d'Ivoire");
  const [newOrgCurrency, setNewOrgCurrency] = useState('XOF');
  const [creatingOrg, setCreatingOrg] = useState(false);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await studyHrApi.updateOrganization(tenantId, {
        name: name.trim(),
        legalName: legalName.trim(),
        country: country.trim(),
        currency,
        matriculePrefix: matriculePrefix.trim().toUpperCase() || 'EMP',
      });
      await Promise.all([onRefresh(), onReloadOrganizations()]);
      onNotify('Paramètres de la société enregistrés.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors de la sauvegarde.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setCreatingOrg(true);
    try {
      const created = await studyHrApi.createOrganization({
        name: newOrgName.trim(),
        country: newOrgCountry.trim() || "Côte d'Ivoire",
        currency: newOrgCurrency,
      });
      setNewOrgOpen(false);
      setNewOrgName('');
      await onReloadOrganizations();
      onSelectOrganization(created.id);
      onNotify(`Société « ${created.name} » créée.`);
    } catch (err: any) {
      onNotify(err?.message || 'Impossible de créer la société.', 'error');
    } finally {
      setCreatingOrg(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <SectionHeader
        title="Paramètres de la société"
        subtitle="Identité, devise de comptabilité et gestion multi-sociétés"
        actions={
          <button type="button" onClick={() => setNewOrgOpen(true)} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" />
            Nouvelle société
          </button>
        }
      />

      <Panel title="Profil de l'entreprise" subtitle="Utilisé sur vos fiches employés, bulletins de salaire et journaux de caisse">
        <form onSubmit={handleSaveOrg} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nom de la société" required>
              <input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Raison sociale / Forme juridique">
              <input value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Ex: SARL, SAS, Entreprise individuelle..." className={inputCls} />
            </Field>
            <Field label="Pays">
              <input value={country} onChange={(e) => setCountry(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Devise par défaut">
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputCls}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Préfixe des matricules employés">
              <input value={matriculePrefix} onChange={(e) => setMatriculePrefix(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="flex justify-end pt-2">
            <button type="submit" disabled={saving} className={btnPrimary}>
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Enregistrement...' : 'Enregistrer les modifications'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel title={`Mes sociétés (${organizations.length})`} subtitle="Basculez entre vos différents espaces d'entreprise">
        <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38] border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
          {organizations.map((item) => {
            const isCurrent = item.id === tenantId;
            return (
              <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#F4F3EE] dark:bg-[#192532] flex items-center justify-center text-[#16242E] dark:text-[#D6A75E] shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                      {item.name}
                    </div>
                    <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0]">
                      {item.country || 'Entreprise'} · {item.currency || 'XOF'}
                    </div>
                  </div>
                </div>
                {isCurrent ? (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#15803D] dark:text-[#34D399]">
                    <Check className="w-3.5 h-3.5" />
                    Active
                  </span>
                ) : (
                  <button type="button" onClick={() => onSelectOrganization(item.id)} className={btnSecondary}>
                    Ouvrir
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      <HrModal open={newOrgOpen} onClose={() => setNewOrgOpen(false)} title="Créer une nouvelle société" size="sm">
        <form onSubmit={handleCreateOrg} className="space-y-3.5">
          <Field label="Nom de la société" required>
            <input value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} required placeholder="Ex: Cabinet Horizon" className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pays">
              <input value={newOrgCountry} onChange={(e) => setNewOrgCountry(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Devise">
              <select value={newOrgCurrency} onChange={(e) => setNewOrgCurrency(e.target.value)} className={inputCls}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewOrgOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={creatingOrg} className={btnPrimary}>
              {creatingOrg ? 'Création...' : 'Créer la société'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
