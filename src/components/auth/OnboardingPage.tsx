import React, { useState } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  AlertCircle,
  Check,
  Upload,
  Clock,
  Fingerprint,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { compressAvatarImage } from '../../services/imageUtils';
import { DnaLogo } from '../DnaLogo';
import { AUTH_CANVAS_STYLE, useAuthViewportLock, AuthSecurityShield } from './AuthBrandIcons';
import {
  isPasskeySupported,
  createBrowserPasskey,
  detectFriendlyDeviceLabel,
  mapWebAuthnErrorToFrench,
} from '../../utils/webauthn';
import studentLogo from '../../assets/student-logo.jpg';
import proLogo from '../../assets/pro-logo.jpg';

export interface CountryMeta {
  name: string;
  dialCode: string;
  flag: string;
  placeholder: string;
  expectedLengths: number[];
  digitHint: string;
}

export const COUNTRY_DATA: Record<string, CountryMeta> = {
  "Côte d'Ivoire": {
    name: "Côte d'Ivoire",
    dialCode: '+225',
    flag: '🇨🇮',
    placeholder: '01 02 03 04 05',
    expectedLengths: [10],
    digitHint: '10 chiffres',
  },
  'Sénégal': {
    name: 'Sénégal',
    dialCode: '+221',
    flag: '🇸🇳',
    placeholder: '77 000 00 00',
    expectedLengths: [9],
    digitHint: '9 chiffres',
  },
  'Mali': {
    name: 'Mali',
    dialCode: '+223',
    flag: '🇲🇱',
    placeholder: '70 00 00 00',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'Burkina Faso': {
    name: 'Burkina Faso',
    dialCode: '+226',
    flag: '🇧🇫',
    placeholder: '70 00 00 00',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'Guinée': {
    name: 'Guinée',
    dialCode: '+224',
    flag: '🇬🇳',
    placeholder: '620 00 00 00',
    expectedLengths: [9],
    digitHint: '9 chiffres',
  },
  'Cameroun': {
    name: 'Cameroun',
    dialCode: '+237',
    flag: '🇨🇲',
    placeholder: '6 00 00 00 00',
    expectedLengths: [9],
    digitHint: '9 chiffres',
  },
  'Gabon': {
    name: 'Gabon',
    dialCode: '+241',
    flag: '🇬🇦',
    placeholder: '06 00 00 00',
    expectedLengths: [7, 8],
    digitHint: '7 ou 8 chiffres',
  },
  'Congo': {
    name: 'Congo',
    dialCode: '+242',
    flag: '🇨🇬',
    placeholder: '06 000 00 00',
    expectedLengths: [9],
    digitHint: '9 chiffres',
  },
  "République démocratique du Congo": {
    name: "République démocratique du Congo",
    dialCode: '+243',
    flag: '🇨🇩',
    placeholder: '81 000 0000',
    expectedLengths: [9, 10],
    digitHint: '9 ou 10 chiffres',
  },
  'Madagascar': {
    name: 'Madagascar',
    dialCode: '+261',
    flag: '🇲🇬',
    placeholder: '32 00 000 00',
    expectedLengths: [9, 10],
    digitHint: '9 ou 10 chiffres',
  },
  'Bénin': {
    name: 'Bénin',
    dialCode: '+229',
    flag: '🇧🇯',
    placeholder: '01 97 00 00 00',
    expectedLengths: [8, 10],
    digitHint: '8 ou 10 chiffres',
  },
  'Togo': {
    name: 'Togo',
    dialCode: '+228',
    flag: '🇹🇬',
    placeholder: '90 00 00 00',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'Niger': {
    name: 'Niger',
    dialCode: '+227',
    flag: '🇳🇪',
    placeholder: '90 00 00 00',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'Tchad': {
    name: 'Tchad',
    dialCode: '+235',
    flag: '🇹🇩',
    placeholder: '66 00 00 00',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'Mauritanie': {
    name: 'Mauritanie',
    dialCode: '+222',
    flag: '🇲🇷',
    placeholder: '45 00 00 00',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'Maroc': {
    name: 'Maroc',
    dialCode: '+212',
    flag: '🇲🇦',
    placeholder: '06 00 00 00 00',
    expectedLengths: [9, 10],
    digitHint: '9 ou 10 chiffres',
  },
  'Algérie': {
    name: 'Algérie',
    dialCode: '+213',
    flag: '🇩🇿',
    placeholder: '05 00 00 00 00',
    expectedLengths: [9, 10],
    digitHint: '9 ou 10 chiffres',
  },
  'Tunisie': {
    name: 'Tunisie',
    dialCode: '+216',
    flag: '🇹🇳',
    placeholder: '20 000 000',
    expectedLengths: [8],
    digitHint: '8 chiffres',
  },
  'France': {
    name: 'France',
    dialCode: '+33',
    flag: '🇫🇷',
    placeholder: '06 12 34 56 78',
    expectedLengths: [9, 10],
    digitHint: '9 ou 10 chiffres',
  },
  'Belgique': {
    name: 'Belgique',
    dialCode: '+32',
    flag: '🇧🇪',
    placeholder: '0470 12 34 56',
    expectedLengths: [9, 10],
    digitHint: '9 ou 10 chiffres',
  },
  'Canada': {
    name: 'Canada',
    dialCode: '+1',
    flag: '🇨🇦',
    placeholder: '514 123 4567',
    expectedLengths: [10],
    digitHint: '10 chiffres',
  },
  'Autre': {
    name: 'Autre',
    dialCode: '+',
    flag: '🌍',
    placeholder: 'Numéro avec indicatif',
    expectedLengths: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    digitHint: '6 à 15 chiffres',
  },
};

export const COUNTRIES = Object.keys(COUNTRY_DATA);

/**
 * Nettoie et extrait les chiffres utiles du numéro de téléphone
 * (enlève espaces, tirets, et l'indicatif s'il a été collé dans le champ)
 */
export function getCleanDigits(rawPhone: string, dialCode?: string): string {
  let digits = (rawPhone || '').replace(/\D/g, '');
  if (dialCode) {
    const dialDigits = dialCode.replace(/\D/g, '');
    if (dialDigits && digits.startsWith(dialDigits) && digits.length > dialDigits.length) {
      digits = digits.slice(dialDigits.length);
    }
  }
  return digits;
}

/**
 * Valide le numéro de téléphone en fonction du pays choisi et de la norme de chiffres requise
 */
export function validatePhoneNumber(rawPhone: string, countryName: string): {
  isValid: boolean;
  cleanDigits: string;
  count: number;
  expectedHint: string;
  error?: string;
} {
  const meta = COUNTRY_DATA[countryName] || COUNTRY_DATA['Autre'];
  const cleanDigits = getCleanDigits(rawPhone, meta.dialCode);
  const count = cleanDigits.length;

  if (!rawPhone || !rawPhone.trim() || count === 0) {
    return {
      isValid: false,
      cleanDigits: '',
      count: 0,
      expectedHint: meta.digitHint,
      error: 'Le numéro de téléphone est obligatoire.',
    };
  }

  const isMatch = meta.expectedLengths.includes(count);
  if (!isMatch) {
    let errorMsg = '';
    if (meta.expectedLengths.length === 1) {
      const exp = meta.expectedLengths[0];
      if (count < exp) {
        const missing = exp - count;
        errorMsg = `Le numéro pour ${meta.name} doit comporter exactement ${exp} chiffres (${count} saisi${count > 1 ? 's' : ''}, il manque ${missing} chiffre${missing > 1 ? 's' : ''}).`;
      } else {
        const excess = count - exp;
        errorMsg = `Le numéro pour ${meta.name} doit comporter exactement ${exp} chiffres (${count} saisi${count > 1 ? 's' : ''}, ${excess} chiffre${excess > 1 ? 's' : ''} en trop).`;
      }
    } else {
      errorMsg = `Le numéro pour ${meta.name} doit comporter ${meta.digitHint} (${count} chiffre${count > 1 ? 's' : ''} saisi${count > 1 ? 's' : ''}).`;
    }

    return {
      isValid: false,
      cleanDigits,
      count,
      expectedHint: meta.digitHint,
      error: errorMsg,
    };
  }

  return {
    isValid: true,
    cleanDigits,
    count,
    expectedHint: meta.digitHint,
  };
}

export const LEVELS = [
  'Lycée / Terminale', 'BTS 1', 'BTS 2', 'Licence 1', 'Licence 2', 'Licence 3',
  'Master 1', 'Master 2', 'Doctorat', 'Formation professionnelle', 'Autre',
];

export const SUGGESTED_DOMAINS = [
  'Enseignement & Éducation',
  'Informatique, Digital & Nouvelles Technologies',
  'Commerce, Vente & E-commerce',
  'Santé, Médecine & Pharmacie',
  'Finance, Banque & Comptabilité',
  'Droit, Justice & Juridique',
  'Ingénierie, BTP & Industrie',
  'Marketing, Communication & Médias',
  'Art, Design & Graphisme',
  'Administration, RH & Management',
  'Agriculture, Élevage & Agroalimentaire',
  'Transport, Logistique & Douane',
  'Tourisme, Hôtellerie & Restauration',
  'Artisanat & Services de proximité',
  'Professionnel indépendant / Consultant',
  'Autre secteur d\'activité',
];

export function OnboardingPage() {
  useAuthViewportLock();
  const { user, token, updateProfile, logout } = useAuth();

  // Étape 1 : Profiling ("Êtes-vous étudiant ?")
  // Étape 2 : Identité & coordonnées
  // Toujours démarrer à l'Étape 1 : Question essentielle "Êtes-vous étudiant ?" (ne jamais sauter)
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isStudent, setIsStudent] = useState<boolean | null>(() => {
    if (user?.is_student === 1) return true;
    if (user?.is_student === 0) return false;
    if (user?.school && user.school !== 'Particulier / Professionnel') return true;
    if (user?.school === 'Particulier / Professionnel') return false;
    return null;
  });

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Champs généraux (communs à tous) - restauration du brouillon si présent
  const [name, setName] = useState(user?.name || '');
  const [country, setCountry] = useState(user?.country || "Côte d'Ivoire");
  const [phone, setPhone] = useState(user?.phone || '');
  const [avatarUrl, setAvatarUrl] = useState(() => {
    if (user?.avatar_url && !user.avatar_url.startsWith('data:image/svg+xml')) {
      return user.avatar_url;
    }
    if (user?.is_student === 0) return proLogo;
    if (user?.is_student === 1) return studentLogo;
    return '';
  });
  const [isCustomAvatar, setIsCustomAvatar] = useState(Boolean(user?.avatar_url && !user.avatar_url.startsWith('data:image/svg+xml')));
  const [showAllDomains, setShowAllDomains] = useState(false);
  const [bio, setBio] = useState(user?.bio || '');

  // Métadonnées du pays actif (indicatif, drapeau, format, nombre de chiffres)
  const currentCountry = COUNTRY_DATA[country] || {
    name: country,
    dialCode: '+225',
    flag: '🇨🇮',
    placeholder: '01 02 03 04 05',
    expectedLengths: [10],
    digitHint: '10 chiffres',
  };

  // Validation en direct du numéro de téléphone selon les normes du pays
  const phoneValidation = React.useMemo(() => {
    return validatePhoneNumber(phone, country);
  }, [phone, country]);

  // Champ spécifique non-étudiant
  const [profession, setProfession] = useState(() => localStorage.getItem('unifolder_user_profession') || '');

  // Champs spécifiques étudiant (ne jamais pré-remplir avec des valeurs par défaut fictives)
  const [school, setSchool] = useState(
    user?.school && user.school !== 'Non renseigné' && user.school !== 'CME - Bingerville' ? user.school : ''
  );
  const [filiere, setFiliere] = useState(
    user?.filiere && user.filiere !== 'Non renseigné' && user.filiere !== 'Électrotechnique' ? user.filiere : ''
  );
  const [level, setLevel] = useState(
    user?.level && user.level !== 'Non spécifié' && user.level !== 'Non renseigné' && user.level !== 'Étudiant' ? user.level : ''
  );

  // ─── Décompteur strict par étape (5 min par étape + limite globale de 30 min en arrière-plan) ───
  // Le compteur d'une étape ne repart JAMAIS à zéro si l'utilisateur rafraîchit, quitte ou change d'état
  const STEP_DURATION_MS = 5 * 60 * 1000;
  const GLOBAL_DURATION_MS = 30 * 60 * 1000;
  const globalDeadlineKey = `sc_global_deadline_${user?.id || 'default'}`;
  const stepDeadlineKey = `sc_step_deadline_${user?.id || 'default'}_step_${step}`;
  const isPurgingRef = React.useRef(false);

  const clearAllOnboardingTimers = React.useCallback(() => {
    const uid = user?.id || 'default';
    localStorage.removeItem(`sc_global_deadline_${uid}`);
    localStorage.removeItem(`sc_step_deadline_${uid}_security`);
    localStorage.removeItem(`sc_step_deadline_${uid}_step_1`);
    localStorage.removeItem(`sc_step_deadline_${uid}_step_2`);
    localStorage.removeItem(`sc_step_deadline_${uid}_step_3`);
    localStorage.removeItem(`sc_onb_start_${uid}`);
    localStorage.removeItem(`sc_onb_last_active_${uid}`);
    localStorage.removeItem('sc_onb_start_default');
    localStorage.removeItem('sc_onb_last_active_default');
  }, [user?.id]);

  // Supprime immédiatement le compte non finalisé + l'adresse email en base D1 et renvoie à l'accueil d'inscription
  const purgeAndRedirectToRegistration = React.useCallback(async (reasonMessage: string) => {
    if (isPurgingRef.current) return;
    isPurgingRef.current = true;
    try {
      await StudyCloudAPI.cancelUnfinalizedAccount(
        { userId: user?.id, email: user?.email },
        token || undefined
      );
    } catch {}
    clearAllOnboardingTimers();
    localStorage.setItem('sc_auth_redirect_mode', 'register');
    localStorage.setItem('sc_auth_redirect_notice', reasonMessage);
    window.dispatchEvent(new Event('studycloud_auth_redirect'));
    logout();
  }, [user?.id, user?.email, token, clearAllOnboardingTimers, logout]);

  // Calcul de l'échéance stricte de l'étape courante basée sur l'horloge locale (ne se réinitialise jamais)
  const getEffectiveStepDeadlineMs = React.useCallback(() => {
    const now = Date.now();
    let globalDl = Number(localStorage.getItem(globalDeadlineKey) || 0);
    if (!globalDl) {
      globalDl = now + GLOBAL_DURATION_MS;
      localStorage.setItem(globalDeadlineKey, String(globalDl));
    }

    let stepDl = Number(localStorage.getItem(stepDeadlineKey) || 0);
    if (!stepDl) {
      stepDl = Math.min(globalDl, now + STEP_DURATION_MS);
      localStorage.setItem(stepDeadlineKey, String(stepDl));
    }
    return Math.min(globalDl, stepDl);
  }, [step, globalDeadlineKey, stepDeadlineKey]);

  const calculateRemainingSeconds = React.useCallback(() => {
    const deadlineMs = getEffectiveStepDeadlineMs();
    const diffSec = Math.ceil((deadlineMs - Date.now()) / 1000);
    return Math.max(0, diffSec);
  }, [getEffectiveStepDeadlineMs]);

  const [timeLeft, setTimeLeft] = useState<number>(calculateRemainingSeconds);
  const [completedProfileForPasskey, setCompletedProfileForPasskey] = useState<any | null>(null);
  const [isActivatingPasskey, setIsActivatingPasskey] = useState(false);
  const [passkeyActivated, setPasskeyActivated] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);

  // Décompteur ininterrompu : s'arrête immédiatement dès que le compte est validé (avant l'étape facultative empreinte)
  React.useEffect(() => {
    if (completedProfileForPasskey) return;
    const syncContinuousTimer = () => {
      const remaining = calculateRemainingSeconds();
      setTimeLeft(remaining);
      if (remaining <= 0) {
        purgeAndRedirectToRegistration(
          "Votre session d'inscription a expiré. Par mesure de sécurité, l'inscription a été interrompue. Veuillez recommencer depuis l'accueil."
        );
      }
    };

    syncContinuousTimer();
    const timer = setInterval(syncContinuousTimer, 500);
    const handleWakeUp = () => syncContinuousTimer();

    document.addEventListener('visibilitychange', handleWakeUp);
    window.addEventListener('focus', handleWakeUp);
    window.addEventListener('pageshow', handleWakeUp);
    window.addEventListener('storage', handleWakeUp);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleWakeUp);
      window.removeEventListener('focus', handleWakeUp);
      window.removeEventListener('pageshow', handleWakeUp);
      window.removeEventListener('storage', handleWakeUp);
    };
  }, [calculateRemainingSeconds, purgeAndRedirectToRegistration, completedProfileForPasskey]);

  // Sauvegarde automatique du brouillon et synchronisation de l'étape en arrière-plan avec D1
  React.useEffect(() => {
    if (!token) return;
    const save = () => {
      StudyCloudAPI.saveOnboardingDraft(token, {
        name,
        school,
        filiere,
        level,
        country,
        phone,
        bio,
        avatarUrl,
        onboarding_step: `step_${step}`,
      })
        .then((res: any) => {
          if (res?.accountDeleted || res?.code === 'REGISTRATION_EXPIRED_DELETED') {
            purgeAndRedirectToRegistration(
              res?.error || "Votre inscription a expiré après 30 minutes et vos informations ont été automatiquement supprimées."
            );
          }
        })
        .catch((err: any) => {
          if (err?.accountDeleted || err?.status === 410 || err?.code === 'REGISTRATION_EXPIRED_DELETED') {
            purgeAndRedirectToRegistration(
              err?.message || "Votre inscription a expiré et vos informations ont été automatiquement supprimées."
            );
          }
        });
    };
    save();
    const interval = setInterval(save, 25000);
    return () => clearInterval(interval);
  }, [token, step, name, school, filiere, level, country, phone, bio, avatarUrl, purgeAndRedirectToRegistration]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Gestion de l'import direct de l'image (logo ou photo) depuis l'appareil
  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAvatarError(null);
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    // 1. Validation de la taille : max 1 Mo (1 048 576 octets)
    const MAX_SIZE_BYTES = 1024 * 1024;
    if (file.size > MAX_SIZE_BYTES) {
      setAvatarError("L'image dépasse 1 Mo. Veuillez choisir une image ne dépassant pas 1 Mo.");
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 2. Validation des formats autorisés : JPG, PNG, BMP
    const validExtensions = ['.jpg', '.jpeg', '.png', '.bmp'];
    const fileName = file.name.toLowerCase();
    const hasValidExt = validExtensions.some((ext) => fileName.endsWith(ext));
    const validMimeTypes = ['image/jpeg', 'image/png', 'image/bmp', 'image/x-ms-bmp'];
    const hasValidMime = validMimeTypes.includes(file.type);

    if (!hasValidExt && !hasValidMime) {
      setAvatarError("Format non autorisé. Les formats d'image autorisés sont JPG, PNG et BMP.");
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 3. Compression et recadrage carré optimal (256x256 px, ~15-25 Ko) pour Cloudflare D1
    compressAvatarImage(file, 256, 0.85)
      .then((result) => {
        setAvatarUrl(result);
        setIsCustomAvatar(true);
      })
      .catch(() => {
        setAvatarError("Impossible de traiter l'image sélectionnée. Veuillez réessayer.");
      });
  };

  // Passage de l'Étape 1 (Choix du profil) vers l'Étape 2
  const handleProceedFromStep1 = () => {
    setError(null);
    if (isStudent === null) {
      setError('Veuillez indiquer si vous êtes étudiant ou non pour continuer.');
      return;
    }
    setStep(2);
  };

  // Validation de l'Étape 2 (Nom, Pays, Téléphone et Profession obligatoires)
  const handleStep2Submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isStudent) {
      // Pour les étudiants, le bouton est "Étape suivante (Études)" : on vérifie l'étape 2 avant d'aller à l'étape 3
      if (!name.trim() || name.trim().length < 2) {
        setError('Le nom complet est obligatoire.');
        return;
      }
      if (!country) {
        setError('Le pays est obligatoire.');
        return;
      }
      if (!phone.trim()) {
        setError('Le numéro de téléphone est obligatoire.');
        return;
      }
      const phoneCheck = validatePhoneNumber(phone, country);
      if (!phoneCheck.isValid) {
        setError(phoneCheck.error || 'Numéro de téléphone invalide pour ce pays.');
        return;
      }
      setStep(3);
    } else {
      // Pour les non-étudiants, le bouton est "Terminer et accéder à StudyCloud" -> Vérification anti-triche stricte
      finalizeOnboarding(false);
    }
  };

  // Validation et soumission finale de l'Étape 3 (Bouton "Terminer et accéder à StudyCloud")
  const handleStep3Submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    finalizeOnboarding(true);
  };

  // Envoi final des données à l'API, vérification anti-triche en base D1, ou rejet + suppression immédiate si incomplet
  const finalizeOnboarding = async (studentStatus: boolean) => {
    setIsLoading(true);
    setError(null);

    const finalName = name.trim();
    const finalSchool = studentStatus
      ? school.trim()
      : 'Professionnel / Particulier';

    const finalFiliere = studentStatus
      ? filiere.trim()
      : profession.trim();

    const finalLevel = studentStatus
      ? level.trim()
      : 'Professionnel';

    const phoneCheck = validatePhoneNumber(phone, country);

    // VÉRIFICATION STRICTE AU CLIC SUR "Terminer et accéder à StudyCloud" :
    // Si toutes les informations obligatoires (téléphone, email, niveau, filière, école, nom) ne sont pas remplies,
    // le compte est refusé, l'email et les informations sont supprimés de la base de données et l'utilisateur est renvoyé à l'accueil
    const isMissingOrInvalidMandatory =
      !finalName || finalName.length < 2 ||
      !user?.email || !user.email.includes('@') ||
      !country ||
      !phone.trim() || !phoneCheck.isValid ||
      !finalSchool || finalSchool.length < 2 || finalSchool === 'Non renseigné' ||
      !finalFiliere || finalFiliere.length < 2 || finalFiliere === 'Non renseigné' ||
      !finalLevel || finalLevel.length < 2 || finalLevel === 'Non spécifié' || finalLevel === 'Non renseigné' || finalLevel === 'Étudiant';

    if (isMissingOrInvalidMandatory) {
      await purgeAndRedirectToRegistration(
        "Inscription incomplète : toutes les informations obligatoires doivent être renseignées. Veuillez recommencer l'inscription depuis l'accueil."
      );
      setIsLoading(false);
      return;
    }

    const finalPhone = `${currentCountry.dialCode} ${phoneCheck.cleanDigits}`;

    // Logo par défaut adapté au profil si aucune image personnalisée importée
    const defaultAvatar = !studentStatus ? proLogo : studentLogo;
    const finalAvatar = isCustomAvatar && avatarUrl.trim()
      ? avatarUrl.trim()
      : defaultAvatar;

    try {
      const res: any = await StudyCloudAPI.completeOnboarding(token!, {
        name: finalName,
        school: finalSchool,
        filiere: finalFiliere,
        level: finalLevel,
        country,
        phone: finalPhone,
        bio: bio.trim(),
        avatarUrl: finalAvatar,
        is_student: studentStatus ? 1 : 0,
        profession: !studentStatus ? profession.trim() : undefined,
      });

      if (res?.accountDeleted || res?.code === 'INCOMPLETE_REGISTRATION_DELETED' || res?.code === 'REGISTRATION_EXPIRED_DELETED') {
        await purgeAndRedirectToRegistration(
          res?.error || "Votre inscription n'a pas pu être validée car certaines informations obligatoires sont manquantes. Veuillez recommencer depuis l'accueil."
        );
        return;
      }

      if (res.success && res.verifiedInDb && res.data) {
        const savedAvatar = res.data.avatar_url || finalAvatar;

        // Enregistrement dans le stockage local uniquement après confirmation de la base de données D1
        localStorage.setItem('unifolder_is_student', studentStatus ? 'true' : 'false');
        localStorage.setItem('unifolder_user_name', res.data.name || finalName);
        localStorage.setItem('unifolder_user_country', res.data.country || country);
        localStorage.setItem('unifolder_user_school', res.data.school || finalSchool);
        localStorage.setItem('unifolder_user_filiere', res.data.filiere || finalFiliere);
        localStorage.setItem('unifolder_user_level', res.data.level || finalLevel);
        if (savedAvatar) {
          localStorage.setItem('unifolder_user_avatar', savedAvatar);
        }
        if (finalPhone) localStorage.setItem('unifolder_user_phone', finalPhone);
        if (!studentStatus && profession.trim()) {
          localStorage.setItem('unifolder_user_profession', profession.trim());
        }

        clearAllOnboardingTimers();

        // Marquer le compte nouvellement créé pour réafficher la bannière de téléchargement en haut à la 1re entrée
        try {
          localStorage.setItem('sc_pwa_post_signup_pending', String(res.data.id || '1'));
          sessionStorage.removeItem('studycloud_pwa_dismissed');
          localStorage.removeItem('studycloud_pwa_dismissed_at');
        } catch {}

        const finalProfilePayload = {
          ...res.data,
          is_onboarded: 1,
          registration_status: 'termine',
          avatar_url: finalAvatar || null,
          is_student: studentStatus ? 1 : 0,
        };

        // Proposer l'activation facultative de l'empreinte / Face ID (Passkey) à la fin de l'inscription
        if (isPasskeySupported() && token) {
          setCompletedProfileForPasskey(finalProfilePayload);
          return;
        }

        updateProfile(finalProfilePayload);
      } else {
        await purgeAndRedirectToRegistration(
          res?.error || "Votre inscription n'a pas pu être validée car certaines informations obligatoires sont manquantes. Veuillez recommencer depuis l'accueil."
        );
      }
    } catch (err: any) {
      if (
        err?.accountDeleted ||
        err?.status === 403 ||
        err?.status === 410 ||
        err?.code === 'INCOMPLETE_REGISTRATION_DELETED' ||
        err?.code === 'REGISTRATION_EXPIRED_DELETED'
      ) {
        await purgeAndRedirectToRegistration(
          err?.message || "Votre session d'inscription a expiré ou des informations obligatoires sont manquantes. Veuillez recommencer depuis l'accueil."
        );
        return;
      }
      setError(err.message || 'Impossible de contacter le serveur StudyCloud.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleActivatePasskeyAfterSignup = async () => {
    if (!token || !completedProfileForPasskey || isActivatingPasskey) return;
    setIsActivatingPasskey(true);
    setPasskeyError(null);
    try {
      const optRes: any = await StudyCloudAPI.getPasskeyRegisterOptions(token);
      if (!optRes?.success || !optRes?.options) {
        throw new Error(optRes?.error || 'Impossible de préparer l’enregistrement biométrique.');
      }
      const credential = await createBrowserPasskey(optRes.options);
      const verifyRes: any = await StudyCloudAPI.verifyPasskeyRegister(token, {
        credential,
        deviceName: detectFriendlyDeviceLabel(),
      });
      if (!verifyRes?.success) {
        throw new Error(verifyRes?.error || 'Impossible d’enregistrer cette clé d’accès.');
      }
      setPasskeyActivated(true);
      window.setTimeout(() => {
        updateProfile(completedProfileForPasskey);
      }, 900);
    } catch (err: any) {
      setPasskeyError(mapWebAuthnErrorToFrench(err));
    } finally {
      setIsActivatingPasskey(false);
    }
  };

  const handleSkipPasskeyAfterSignup = () => {
    if (!completedProfileForPasskey) return;
    updateProfile(completedProfileForPasskey);
  };

  if (completedProfileForPasskey) {
    return (
      <div className="sc-auth-viewport z-[99997] text-white" style={AUTH_CANVAS_STYLE}>
        <AuthSecurityShield />
        <div
          className="sc-auth-center-wrap min-h-full w-full flex flex-col items-center justify-center px-4 sm:px-6"
          style={{
            paddingTop: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
            paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          <div className="relative z-10 w-full max-w-xl bg-[#12163b]/72 backdrop-blur-md border border-white/20 rounded-[4px] overflow-hidden shadow-2xl">
            <div className="w-full h-1 bg-emerald-500" />
            <div className="p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/12">
                <div className="flex items-center gap-2.5 notranslate select-none">
                  <DnaLogo className="w-9 h-9 shrink-0" glow={false} />
                  <div className="flex flex-col leading-tight">
                    <span className="font-black text-lg tracking-tight leading-none">
                      <span className="text-orange-500">Study</span>
                      <span className="text-blue-400">Cloud</span>
                    </span>
                    <span className="text-[8.5px] text-white/55 font-bold uppercase tracking-[0.16em] mt-1">
                      DKD TECHNOLOGIES
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Compte validé</span>
                </span>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-[4px] bg-orange-500/20 border border-orange-400/45 flex items-center justify-center text-orange-300 shrink-0">
                  <Fingerprint className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                    Sécurité rapide · Facultatif
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Enregistrez votre empreinte / Face ID
                  </h2>
                  <p className="text-xs sm:text-sm text-white/70 mt-1.5 leading-relaxed">
                    Connectez-vous ensuite en un geste sans taper de mot de passe. Votre clé reste protégée sur cet appareil et ne fonctionne que sur le vrai site StudyCloud.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-[4px] bg-white/[0.06] border border-white/15 flex items-start gap-2.5 text-xs text-white/75 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                <span>
                  Vous pouvez passer cette étape maintenant et l’activer ou la retirer à tout moment dans <strong>Profil → Paramètres du compte</strong>.
                </span>
              </div>

              {passkeyActivated && (
                <div className="p-3.5 rounded-[4px] bg-emerald-500/20 border border-emerald-400/55 flex items-center gap-2.5 text-emerald-100 text-xs sm:text-sm font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span>Empreinte / Face ID activée avec succès ! Ouverture de votre espace...</span>
                </div>
              )}

              {passkeyError && (
                <div className="p-3 rounded-[4px] bg-red-500/15 border border-red-400/50 flex items-start gap-2 text-red-100 text-xs">
                  <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{passkeyError}</span>
                </div>
              )}

              <div className="pt-2 border-t border-white/12 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleActivatePasskeyAfterSignup}
                  disabled={isActivatingPasskey || passkeyActivated}
                  className="flex-1 h-11 px-5 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/40 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-55"
                >
                  {isActivatingPasskey ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Validation biométrique...</span>
                    </>
                  ) : (
                    <>
                      <Fingerprint className="w-4 h-4" />
                      <span>Activer mon empreinte / Face ID</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSkipPasskeyAfterSignup}
                  disabled={isActivatingPasskey || passkeyActivated}
                  className="sm:w-auto h-11 px-5 rounded-[4px] font-semibold text-xs sm:text-sm text-white/85 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Plus tard
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const inputClass =
    'w-full h-10 sm:h-10.5 px-3.5 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors';
  const textareaClass =
    'w-full px-3.5 py-2 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors resize-none';

  // Calcul du pourcentage de progression
  const getProgressPercentage = () => {
    if (step === 1) return isStudent === false ? 50 : 33;
    if (isStudent) {
      return step === 2 ? 66 : 100;
    } else {
      return 100;
    }
  };

  const totalSteps = isStudent === false ? 2 : 3;
  const sidebarSteps =
    isStudent === false
      ? [
          { num: 1, title: 'Type de profil', desc: 'Étudiant ou standard / pro' },
          { num: 2, title: 'Identité & coordonnées', desc: 'Nom, pays, téléphone, activité' },
        ]
      : [
          { num: 1, title: 'Type de profil', desc: 'Étudiant ou standard / pro' },
          { num: 2, title: 'Identité & coordonnées', desc: 'Nom, pays, téléphone, photo' },
          { num: 3, title: 'Parcours académique', desc: 'Établissement, filière, niveau' },
        ];

  return (
    <div
      className="sc-auth-viewport z-[99997] text-white"
      style={AUTH_CANVAS_STYLE}
    >
      <AuthSecurityShield />
      <div
        className="sc-auth-center-wrap min-h-full w-full flex flex-col items-center justify-center px-3 sm:px-5 lg:px-6"
        style={{
          paddingTop: 'calc(0.85rem + env(safe-area-inset-top, 0px))',
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Cadre principal pleine largeur maîtrisée, structuré, carré et sans défilement inutile sur PC */}
        <div className="relative z-10 w-full max-w-[1320px] bg-[#12163b]/68 backdrop-blur-md border border-white/20 rounded-[4px] overflow-hidden shadow-2xl">
          {/* Barre fine de progression en haut du cadre */}
          <div className="w-full h-1 bg-white/10">
            <div
              className="h-full bg-[#EA580C] transition-all duration-300"
              style={{ width: `${getProgressPercentage()}%` }}
            />
          </div>

          {/* Compte à rebours toujours EN HAUT — grand, encadré et en rouge (mobile & ordinateur) */}
          <div
            className="w-full px-4 sm:px-6 py-2.5 bg-red-600/20 border-b-2 border-red-500 flex flex-wrap items-center justify-between gap-2.5"
            title="Délai restant pour finaliser cette étape"
          >
            <div className="flex items-center gap-2.5 text-red-100 min-w-0">
              <div className="w-8 h-8 rounded-[4px] bg-red-600 border border-red-300/70 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-red-200 leading-none">
                  Compte à rebours — Étape {step} sur {totalSteps}
                </p>
                <p className="text-xs sm:text-sm font-bold text-white mt-0.5 leading-tight">
                  Temps restant pour finaliser cette étape
                </p>
              </div>
            </div>
            <div className="px-4 py-1.5 rounded-[4px] bg-red-600 border-2 border-red-300 shadow-[0_0_16px_rgba(239,68,68,0.45)] flex items-center justify-center shrink-0">
              <span className="font-mono font-black text-xl sm:text-2xl tracking-wider text-white tabular-nums leading-none">
                {formatTime(timeLeft)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche compacte : Navigation d'étapes structurée */}
            <aside className="md:col-span-3 bg-white/[0.04] border-b md:border-b-0 md:border-r border-white/15 p-4 sm:p-5 flex flex-col justify-between gap-4">
              <div>
                {/* Identité StudyCloud officielle */}
                <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-white/12 notranslate select-none">
                  <div className="flex items-center gap-2.5">
                    <DnaLogo className="w-8 h-8 shrink-0" glow={false} />
                    <div className="flex flex-col leading-tight">
                      <span className="text-base font-black tracking-tight leading-none">
                        <span className="text-orange-500">Study</span>
                        <span className="text-blue-400">Cloud</span>
                      </span>
                      <span className="text-[8px] uppercase font-bold tracking-[0.16em] text-white/55 mt-1">
                        DKD TECHNOLOGIES
                      </span>
                    </div>
                  </div>
                  <span className="md:hidden text-[11px] font-mono font-bold text-white/75 px-2 py-0.5 rounded-[3px] bg-white/[0.08] border border-white/20">
                    {step}/{totalSteps}
                  </span>
                </div>

                {/* Liste verticale des étapes (desktop) */}
                <div className="hidden md:block divide-y divide-white/12 border-t border-b border-white/12">
                  {sidebarSteps.map((s) => {
                    const isDone = step > s.num;
                    const isCurrent = step === s.num;
                    return (
                      <div
                        key={s.num}
                        className={`py-3 flex items-start gap-2.5 ${!isCurrent && !isDone ? 'opacity-60' : ''}`}
                      >
                        <span
                          className={`w-6 h-6 rounded-[3px] text-[11px] font-mono font-bold flex items-center justify-center shrink-0 border ${
                            isDone
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                              : isCurrent
                                ? 'bg-[#EA580C] border-orange-400/50 text-white'
                                : 'bg-white/[0.08] border-white/25 text-white/75'
                          }`}
                        >
                          {isDone ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : `0${s.num}`}
                        </span>
                        <div className="min-w-0">
                          <p className={`text-xs font-bold ${isCurrent ? 'text-white' : 'text-white/85'}`}>
                            {s.title}
                          </p>
                          <p className="text-[11px] text-white/55 mt-0.5 leading-snug">{s.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Compte actif (desktop) */}
              <div className="hidden md:block space-y-2">
                {user?.email && (
                  <div className="px-3 py-2.5 rounded-[4px] bg-white/[0.07] border border-white/18">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/55">Compte actif</p>
                    <p className="text-xs font-semibold text-white truncate mt-0.5">{user.email}</p>
                  </div>
                )}
              </div>
            </aside>

            {/* Colonne droite large : Tout visible sans défilement sur ordinateur */}
            <div className="md:col-span-9 p-4 sm:p-6 lg:p-6">
              {/* En-tête de l'étape */}
              <div className="pb-3 mb-4 border-b border-white/12 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-0.5">
                    Étape {step} sur {totalSteps}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight leading-tight">
                    {step === 1 && 'Êtes-vous actuellement étudiant ?'}
                    {step === 2 && (isStudent ? 'Votre identité et coordonnées' : 'Informations de votre compte')}
                    {step === 3 && 'Votre établissement et parcours'}
                  </h2>
                  <p className="text-xs text-white/65 mt-0.5 leading-relaxed">
                    {step === 1 && 'Sélectionnez le profil correspondant à votre situation pour adapter votre espace.'}
                    {step === 2 &&
                      (isStudent
                        ? 'Renseignez vos coordonnées personnelles pour sécuriser votre profil.'
                        : 'Aucune information scolaire n’est demandée — renseignez ces champs essentiels pour accéder directement à StudyCloud.')}
                    {step === 3 && 'Indiquez votre établissement, votre filière et votre niveau d’études.'}
                  </p>
                </div>
              </div>

              {/* Message d'erreur global */}
              {error && (
                <div className="mb-4 p-3 rounded-[4px] bg-red-500/15 border border-red-400/50 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                  <p className="text-xs sm:text-sm text-red-100 font-medium leading-relaxed">{error}</p>
                </div>
              )}

              {/* ════════════════════════════════════════════════════════════════════════
                  ÉTAPE 1 : QUESTION ESSENTIELLE : "Êtes-vous étudiant ?"
                  ════════════════════════════════════════════════════════════════════════ */}
              {step === 1 && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Option 1 : OUI, JE SUIS ÉTUDIANT */}
                    <button
                      type="button"
                      id="onboard-choice-student"
                      onClick={() => {
                        setIsStudent(true);
                        if (!isCustomAvatar) setAvatarUrl(studentLogo);
                        setError(null);
                      }}
                      className={`relative p-5 sm:p-6 rounded-[4px] text-left cursor-pointer transition-colors border flex flex-col justify-between ${
                        isStudent === true
                          ? 'bg-orange-500/[0.14] border-orange-400'
                          : 'bg-white/[0.07] border-white/22 hover:border-white/40 hover:bg-white/[0.10]'
                      }`}
                    >
                      {isStudent === true && (
                        <div className="absolute top-4 right-4 w-5 h-5 rounded-[3px] bg-[#EA580C] flex items-center justify-center text-white">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      )}

                      <div>
                        <div className="w-14 h-14 rounded-[4px] bg-white border border-white/25 flex items-center justify-center mb-3.5 p-1.5 overflow-hidden">
                          <img src={studentLogo} alt="Profil étudiant" className="w-full h-full object-contain" />
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-orange-400 block mb-1">
                          Profil académique
                        </span>
                        <h4 className="text-base sm:text-lg font-bold text-white mb-1.5">
                          Oui, je suis étudiant
                        </h4>
                        <p className="text-xs text-white/65 leading-relaxed">
                          Lycée, université, BTS, grande école ou préparation de concours.
                        </p>
                      </div>
                    </button>

                    {/* Option 2 : NON, JE NE SUIS PAS ÉTUDIANT */}
                    <button
                      type="button"
                      id="onboard-choice-non-student"
                      onClick={() => {
                        setIsStudent(false);
                        if (!isCustomAvatar) setAvatarUrl(proLogo);
                        setError(null);
                      }}
                      className={`relative p-5 sm:p-6 rounded-[4px] text-left cursor-pointer transition-colors border flex flex-col justify-between ${
                        isStudent === false
                          ? 'bg-orange-500/[0.14] border-orange-400'
                          : 'bg-white/[0.07] border-white/22 hover:border-white/40 hover:bg-white/[0.10]'
                      }`}
                    >
                      {isStudent === false && (
                        <div className="absolute top-4 right-4 w-5 h-5 rounded-[3px] bg-[#EA580C] flex items-center justify-center text-white">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      )}

                      <div>
                        <div className="w-14 h-14 rounded-[4px] bg-white border border-white/25 flex items-center justify-center mb-3.5 p-1.5 overflow-hidden">
                          <img src={proLogo} alt="Profil standard / pro" className="w-full h-full object-contain" />
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-orange-400 block mb-1">
                          Profil standard / Pro
                        </span>
                        <h4 className="text-base sm:text-lg font-bold text-white mb-1.5">
                          Non, je ne suis pas étudiant
                        </h4>
                        <p className="text-xs text-white/65 leading-relaxed">
                          Professionnel, enseignant, particulier, commerçant ou indépendant.
                        </p>
                      </div>
                    </button>
                  </div>

                  <div className="pt-4 border-t border-white/12 flex justify-end">
                    <button
                      id="onboard-continue-btn"
                      type="button"
                      onClick={handleProceedFromStep1}
                      className={`w-full sm:w-auto h-11 px-7 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors cursor-pointer ${
                        isStudent === null ? 'opacity-65' : ''
                      }`}
                    >
                      <span>Continuer</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* ════════════════════════════════════════════════════════════════════════
                  ÉTAPE 2 : IDENTITÉ & COORDONNÉES (Grille large PC sans défilement)
                  ════════════════════════════════════════════════════════════════════════ */}
              {step === 2 && (
                <form onSubmit={handleStep2Submit} noValidate className="space-y-4">
                  {/* Ligne 1 : Nom complet + Pays + Numéro de téléphone côte à côte sur PC */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 items-start">
                    <div>
                      <label htmlFor="onboard-name" className="text-xs font-semibold text-white/90 mb-1 block">
                        Nom complet <span className="text-orange-400">*</span>
                      </label>
                      <input
                        id="onboard-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ex : Konan Alexandre"
                        required
                        autoFocus
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label htmlFor="onboard-country" className="text-xs font-semibold text-white/90 mb-1 block">
                        Pays <span className="text-orange-400">*</span>
                      </label>
                      <select
                        id="onboard-country"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        required
                        className={`${inputClass} cursor-pointer`}
                      >
                        {COUNTRIES.map((c) => {
                          const meta = COUNTRY_DATA[c];
                          return (
                            <option key={c} value={c} className="bg-[#162044] text-white">
                              {meta ? `${c} (${meta.dialCode})` : c}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="onboard-phone" className="text-xs font-semibold text-white/90 mb-1 flex items-center justify-between gap-2">
                        <span>Téléphone <span className="text-orange-400">*</span></span>
                        <span className="text-[10.5px] font-mono text-white/60">
                          {currentCountry.digitHint}
                        </span>
                      </label>
                      <div
                        className={`flex h-10 sm:h-10.5 rounded-[4px] overflow-hidden bg-white/[0.10] border transition-colors ${
                          phone.trim() && !phoneValidation.isValid && phoneValidation.count > 0
                            ? 'border-red-400'
                            : phone.trim() && phoneValidation.isValid
                              ? 'border-emerald-400'
                              : 'border-white/25 hover:border-white/40 focus-within:border-orange-500'
                        }`}
                      >
                        <div
                          className="flex items-center px-2.5 bg-white/[0.08] border-r border-white/20 text-orange-300 font-mono font-bold text-xs select-none shrink-0"
                          title={`Indicatif téléphonique pour ${country}`}
                        >
                          {currentCountry.dialCode}
                        </div>
                        <input
                          id="onboard-phone"
                          type="tel"
                          value={phone}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^\d\s\-\.]/g, '');
                            setPhone(cleaned);
                            if (error) setError(null);
                          }}
                          placeholder={currentCountry.placeholder}
                          required
                          className="w-full px-3 text-sm font-medium text-white placeholder-white/50 outline-none bg-transparent"
                        />
                      </div>

                      <div className="mt-1 min-h-[15px] text-[10.5px] flex items-center gap-1">
                        {!phone.trim() ? (
                          <span className="text-white/55 truncate">
                            Exigé : <strong className="text-white/85">{currentCountry.digitHint}</strong> (ex : {currentCountry.placeholder})
                          </span>
                        ) : phoneValidation.isValid ? (
                          <span className="text-emerald-300 flex items-center gap-1 font-medium">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            Valide ({phoneValidation.count} chiffres)
                          </span>
                        ) : (
                          <span className="text-amber-300 flex items-center gap-1 font-medium">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            {phoneValidation.error}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Ligne 2 : Disposition 2 colonnes sur PC (Profession+Suggestions à gauche, Photo+Bio à droite) */}
                  <div className={isStudent ? 'space-y-3' : 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start'}>
                    {/* Profession / Domaine (non-étudiants uniquement) */}
                    {!isStudent && (
                      <div className="lg:col-span-7 space-y-2">
                        <div className="flex items-center justify-between">
                          <label htmlFor="onboard-profession" className="text-xs font-semibold text-white/90">
                            Profession ou domaine d’activité <span className="text-orange-400">*</span>
                          </label>
                          <span className="text-[10.5px] font-semibold text-white/55">Obligatoire</span>
                        </div>

                        <input
                          id="onboard-profession"
                          type="text"
                          list="domain-suggestions-list"
                          value={profession}
                          onChange={(e) => setProfession(e.target.value)}
                          placeholder="Sélectionnez un domaine ci-dessous ou saisissez le vôtre..."
                          required
                          className={inputClass}
                        />
                        <datalist id="domain-suggestions-list">
                          {SUGGESTED_DOMAINS.map((dom) => (
                            <option key={dom} value={dom} />
                          ))}
                        </datalist>

                        <div className="pt-0.5 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-white/65 font-medium">
                              Suggestions rapides :
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowAllDomains((prev) => !prev)}
                              className="text-orange-400 hover:text-orange-300 font-semibold transition-colors cursor-pointer"
                            >
                              {showAllDomains ? 'Voir moins' : `Voir tout (${SUGGESTED_DOMAINS.length})`}
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                            {(showAllDomains ? SUGGESTED_DOMAINS : SUGGESTED_DOMAINS.slice(0, 8)).map((dom) => {
                              const isSelected = profession.trim().toLowerCase() === dom.toLowerCase();
                              return (
                                <button
                                  key={dom}
                                  type="button"
                                  onClick={() => setProfession(dom)}
                                  className={`px-2.5 py-1 rounded-[4px] text-[11px] font-medium transition-colors cursor-pointer border ${
                                    isSelected
                                      ? 'bg-[#EA580C] text-white border-orange-400/60'
                                      : 'bg-white/[0.08] hover:bg-white/[0.15] text-white/85 hover:text-white border-white/20'
                                  }`}
                                >
                                  {isSelected ? '✓ ' : ''}
                                  {dom}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Colonne Photo + Bio courte */}
                    <div className={isStudent ? 'space-y-3' : 'lg:col-span-5 space-y-3'}>
                      {/* Photo de profil ou Logo */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-semibold text-white/90">
                            {isStudent ? 'Photo de profil' : 'Photo de profil ou logo'}
                          </label>
                          <span className="text-[10.5px] font-medium text-white/60">
                            {isCustomAvatar ? 'Personnalisée' : 'Logo par défaut'}
                          </span>
                        </div>

                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".jpg,.jpeg,.png,.bmp,image/jpeg,image/png,image/bmp"
                          onChange={handleAvatarFileChange}
                          className="hidden"
                        />

                        <div className="p-3 rounded-[4px] bg-white/[0.07] border border-white/20 flex items-center gap-3.5">
                          <div className="relative shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-[4px] overflow-hidden border border-white/25 bg-white flex items-center justify-center group">
                            <img
                              src={avatarUrl || (!isStudent ? proLogo : studentLogo)}
                              alt="Aperçu photo de profil"
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="text-[10px] font-semibold text-white bg-[#EA580C] px-2 py-0.5 rounded-[3px] cursor-pointer"
                              >
                                Changer
                              </button>
                            </div>
                          </div>

                          <div className="flex-1 text-left min-w-0">
                            <h4 className="text-xs font-bold text-white truncate">
                              {isCustomAvatar
                                ? 'Image personnalisée'
                                : !isStudent
                                  ? 'Logo Profil Professionnel'
                                  : 'Logo Profil Étudiant'}
                            </h4>
                            <p className="text-[10.5px] text-white/60 mb-2 leading-snug">
                              JPG, PNG, BMP (1 Mo max).
                            </p>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="h-8 px-3 rounded-[4px] text-xs font-semibold text-white bg-white/[0.12] hover:bg-white/[0.20] border border-white/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Upload className="w-3.5 h-3.5 text-orange-400" />
                              <span>{isCustomAvatar ? "Changer l'image" : 'Importer une image'}</span>
                            </button>
                          </div>
                        </div>

                        {avatarError && (
                          <div className="mt-1.5 p-2 rounded-[4px] bg-red-500/15 border border-red-400/50 flex items-center gap-2 text-xs text-red-100 font-medium">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-300" />
                            <span>{avatarError}</span>
                          </div>
                        )}
                      </div>

                      {/* Bio courte (non-étudiants) */}
                      {!isStudent && (
                        <div>
                          <label htmlFor="onboard-bio" className="text-xs font-semibold text-white/90 mb-1 block">
                            Courte présentation (optionnel)
                          </label>
                          <textarea
                            id="onboard-bio"
                            value={bio}
                            onChange={(e) => setBio(e.target.value)}
                            placeholder="Présentez brièvement vos activités ou vos objectifs..."
                            rows={2}
                            className={textareaClass}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Boutons d'action */}
                  <div className="pt-3.5 border-t border-white/12 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setStep(1);
                        setError(null);
                      }}
                      className="h-10 sm:h-11 px-4 rounded-[4px] font-semibold text-sm text-white/85 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Retour</span>
                    </button>

                    <button
                      id={isStudent ? 'onboard-next-school-btn' : 'onboard-submit-pro-btn'}
                      type="submit"
                      disabled={isLoading}
                      className="flex-1 sm:flex-none h-10 sm:h-11 px-6 rounded-[4px] font-bold text-white text-sm bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 flex items-center justify-center gap-2 transition-colors disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isLoading ? (
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                      ) : isStudent ? (
                        <>
                          <span>Étape suivante (Études)</span>
                          <ChevronRight className="w-4 h-4" />
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Terminer et accéder à StudyCloud</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* ════════════════════════════════════════════════════════════════════════
                  ÉTAPE 3 : PARCOURS ACADÉMIQUE (ÉTUDIANTS UNIQUEMENT)
                  ════════════════════════════════════════════════════════════════════════ */}
              {step === 3 && isStudent && (
                <form onSubmit={handleStep3Submit} noValidate className="space-y-4">
                  {/* École, Filière & Niveau sur 3 colonnes sur grand écran */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label htmlFor="onboard-school" className="text-xs font-semibold text-white/90 mb-1 block">
                        École / Université <span className="text-orange-400">*</span>
                      </label>
                      <input
                        id="onboard-school"
                        type="text"
                        value={school}
                        onChange={(e) => setSchool(e.target.value)}
                        placeholder="Ex : CME, INPHB, Univ. FHB..."
                        required
                        autoFocus
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label htmlFor="onboard-filiere" className="text-xs font-semibold text-white/90 mb-1 block">
                        Filière / Spécialité <span className="text-orange-400">*</span>
                      </label>
                      <input
                        id="onboard-filiere"
                        type="text"
                        value={filiere}
                        onChange={(e) => setFiliere(e.target.value)}
                        placeholder="Ex : Informatique, Électrotech..."
                        required
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label htmlFor="onboard-level" className="text-xs font-semibold text-white/90 mb-1 block">
                        Niveau d’études <span className="text-orange-400">*</span>
                      </label>
                      <select
                        id="onboard-level"
                        value={level}
                        onChange={(e) => setLevel(e.target.value)}
                        required
                        className={`${inputClass} cursor-pointer`}
                      >
                        <option value="" className="bg-[#162044] text-white/70">
                          Choisir un niveau d’études...
                        </option>
                        {LEVELS.map((l) => (
                          <option key={l} value={l} className="bg-[#162044] text-white">
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Bio courte */}
                  <div>
                    <label htmlFor="onboard-bio" className="text-xs font-semibold text-white/90 mb-1 block">
                      Bio courte (optionnel)
                    </label>
                    <textarea
                      id="onboard-bio"
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Quelques mots sur vos études ou vos objectifs..."
                      rows={2}
                      className={textareaClass}
                    />
                  </div>

                  <div className="pt-3.5 border-t border-white/12 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setStep(2);
                        setError(null);
                      }}
                      className="h-10 sm:h-11 px-4 rounded-[4px] font-semibold text-sm text-white/85 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Retour</span>
                    </button>

                    <button
                      id="onboard-submit-student-btn"
                      type="submit"
                      disabled={isLoading}
                      className="flex-1 sm:flex-none h-10 sm:h-11 px-6 rounded-[4px] font-bold text-white text-sm bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 flex items-center justify-center gap-2 transition-colors disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isLoading ? (
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>{isLoading ? 'Enregistrement...' : 'Terminer et accéder à StudyCloud'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
