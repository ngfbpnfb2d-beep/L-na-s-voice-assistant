export interface ExperienceItem {
  id: string;
  period: string;
  role: string;
  organization: string;
  location: string;
  category: 'events' | 'international';
  highlights: string[];
  voicePrompt: string;
}

export interface EducationItem {
  id: string;
  period: string;
  institution: string;
  degree: string;
  details: string;
}

export interface CompetencyItem {
  index: string;
  title: string;
  description: string;
}

export const LENA_PROFILE = {
  fullName: 'Léna Le Coeur',
  title: 'Étudiante M2 · Cheffe de projet événementiel',
  location: 'Paris (75)',
  email: 'lena.lecoeur@icloud.com',
  phone: '07 68 08 43 95',
  phoneHref: 'tel:+33768084395',
  pdfPath: '/assets/aistudio/Le_na_Le_Coeur_f2950eb7.pdf',
  summary:
    'Étudiante en Master 2 Communication & Marketing Digital (Full English) à l’EFAP Paris, spécialisée en conception, scénographie et coordination logistique d’événements corporate et internationaux éco-responsables.',
  metrics: [
    { value: '2022–2027', label: 'EFAP Paris · MBA Full English' },
    { value: 'Paris · Prague · Madrid', label: 'Événements corporate pilotés' },
    { value: 'Jan–Mai 2026', label: 'Glasgow Caledonian University' },
    { value: 'FR / EN / ES', label: 'Français · English · Español' },
  ],
  experiences: [
    {
      id: 'glasgow',
      period: 'Janvier à mai 2026',
      role: 'Échange universitaire',
      organization: 'Glasgow Caledonian University',
      location: 'Glasgow, Écosse',
      category: 'international',
      highlights: [
        'Étude de modules spécialisés en gestion événementielle : Event Industry and Typologies, Tourism and Event Operations et Social Media Marketing.',
        'Intégration au sein d’une classe écossaise : communication interculturelle, travail d’équipe et adaptabilité.',
        'Acquisition d’une vision internationale des secteurs de l’événementiel, du marketing et de la communication.',
      ],
      voicePrompt:
        'Peux-tu me parler de l’échange universitaire de Léna à Glasgow Caledonian University et des modules qu’elle y a suivis ?',
    },
    {
      id: 'mythologies',
      period: 'Septembre à décembre 2025',
      role: 'Cheffe de projet events junior',
      organization: 'Agence Mythologies',
      location: 'Paris',
      category: 'events',
      highlights: [
        'Analyse des briefs clients et réalisation de benchmarks pour proposer des concepts créatifs.',
        'Participation à la conception et au développement de projets : recommandations stratégiques, scénographie et expérience clients.',
        'Recherche, sélection et coordination des lieux et prestataires en fonction des besoins et des budgets clients.',
        'Contribution à l’intégration des enjeux RSE dans les événements.',
      ],
      voicePrompt:
        'Quelles étaient les missions de Léna en tant que Cheffe de projet events junior chez Agence Mythologies ?',
    },
    {
      id: 'amundi',
      period: 'Septembre à janvier 2025',
      role: 'Assistante cheffe de projet events',
      organization: 'Amundi AM',
      location: 'France · Prague · Madrid',
      category: 'events',
      highlights: [
        'Organisation d’événements corporate en France, à Prague et à Madrid.',
        'Gestion complète des événements de A à Z, sélection et demande de devis auprès des prestataires.',
        'Coordination avec les fournisseurs et gestion logistique (signalétique, badges, livraisons).',
        'Utilisation de la plateforme Lyyti pour les invitations et le suivi, ajustement des ressources selon les inscriptions.',
      ],
      voicePrompt:
        'Comment Léna a-t-elle géré les événements corporate internationaux chez Amundi AM avec Lyyti ?',
    },
  ] as ExperienceItem[],
  education: [
    {
      id: 'efap',
      period: '2022 – 2027',
      institution: 'EFAP Paris',
      degree: 'MBA Communication & Marketing Digital Full English',
      details: 'Parcours complet en anglais axé sur la stratégie de communication, le marketing digital et le pilotage de projets événementiels.',
    },
    {
      id: 'lycee',
      period: '2022',
      institution: 'Lycée Jean Jacques Rousseau',
      degree: 'Baccalauréat Général',
      details: 'Spécialités LLCE (Langues, Littératures et Cultures Étrangères), SES et Géopolitique.',
    },
  ] as EducationItem[],
  competencies: [
    {
      index: '01.',
      title: 'Gestion du stress & écoute active',
      description: 'Habilité dans la gestion du stress et écoute attentive des équipes et des prestataires sur le terrain.',
    },
    {
      index: '02.',
      title: 'Logistique & technique éco-responsable',
      description: 'Coordination logistique et gestion technique lors d’événements avec intégration concrète des enjeux RSE.',
    },
    {
      index: '03.',
      title: 'Collaboration multi-parties prenantes',
      description: 'Capacité à travailler efficacement en équipe et à fédérer clients, fournisseurs, lieux et intervenants.',
    },
    {
      index: '04.',
      title: 'Adaptabilité internationale',
      description: 'Gestion et intégration fluide au sein de communautés et d’équipes multiculturelles (France, Écosse, Europe).',
    },
    {
      index: '05.',
      title: 'Pilotage multi-projets & délais',
      description: 'Capacité à gérer plusieurs projets simultanément de A à Z tout en respectant les échéances et budgets.',
    },
  ] as CompetencyItem[],
  starterPrompts: [
    {
      label: 'Présente-moi le parcours de Léna',
      prompt: 'Bonjour ! Présente-moi brièvement le parcours de Léna Le Coeur et ses points forts en événementiel.',
    },
    {
      label: 'Ses missions chez Amundi AM',
      prompt: 'Quels types d’événements Léna a-t-elle organisés chez Amundi AM en France, à Prague et à Madrid ?',
    },
    {
      label: 'Introduce Léna in English',
      prompt: 'Hello! Could you introduce Léna Le Coeur’s background and her Glasgow exchange in English?',
    },
    {
      label: 'Presentar a Léna en español',
      prompt: '¡Hola! ¿Puedes presentarme el perfil de Léna Le Coeur y su experiencia internacional en Madrid, Praga y Glasgow en español?',
    },
  ],
};
