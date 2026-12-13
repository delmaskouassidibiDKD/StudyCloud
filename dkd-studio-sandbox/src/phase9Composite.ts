/**
 * ============================================================================
 * DKD STUDIO — PHASE 9 : MODÈLE COMPOSITE (V0) + RAG DYNAMIQUE + .dkd/ignore
 * ============================================================================
 * Implémente les techniques d'ingénierie système de Vercel v0, Lovable & Bolt :
 *  1. Auto-correcteur déterministe d'icônes `lucide-react` à la volée (remplace
 *     toute icône inventée par l'icône réelle la plus proche via table d'alias
 *     + distance de Levenshtein, sans casser le build).
 *  2. Autofixer rapide (< 5 ms) avant écriture disque :
 *     - Imports relatifs `./ui/...` / `../data/...` -> `@/...`
 *     - Hooks React manquants (`useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`)
 *     - Déduplication d'imports nommés (zéro TS2300)
 *     - Détection des packages npm manquants vs Template Doré
 *  3. RAG dynamique de recettes de code vérifiées (`selectDynamicCodeRecipes`)
 *     injecté uniquement selon l'intention du prompt (Recharts, formulaires,
 *     panier, tableau triable, Kanban, thème clair/sombre).
 *  4. Moteur `.dkd/ignore` (compatible `.bolt/ignore`) pour exclure des dossiers
 *     lourds du contexte LLM et verrouiller (`@lock`) les fichiers sensibles.
 * ============================================================================
 */

import { autoFixTypeScriptImports } from "./promptComposer";
import { normalizeWorkspaceRelPath } from "./phase1Guards";

export interface MinimalToolSpec {
  name: string;
}

/**
 * Catalogue vérifié des icônes les plus utilisées de `lucide-react` (^0.468.0).
 * Toute icône présente dans ce Set est garantie d'exister dans le bundle.
 */
export const KNOWN_LUCIDE_ICONS = new Set<string>([
  "Activity", "Airplay", "AlarmClock", "AlertCircle", "AlertOctagon", "AlertTriangle",
  "AlignCenter", "AlignJustify", "AlignLeft", "AlignRight", "Anchor", "Aperture",
  "AppWindow", "Archive", "AreaChart", "ArrowBigDown", "ArrowBigLeft", "ArrowBigRight",
  "ArrowBigUp", "ArrowDown", "ArrowDownCircle", "ArrowDownLeft", "ArrowDownRight",
  "ArrowLeft", "ArrowLeftCircle", "ArrowLeftRight", "ArrowRight", "ArrowRightCircle",
  "ArrowUp", "ArrowUpCircle", "ArrowUpDown", "ArrowUpLeft", "ArrowUpRight", "AtSign",
  "Atom", "Award", "Baby", "Badge", "BadgeAlert", "BadgeCheck", "BadgeDollarSign",
  "BadgeInfo", "BadgeMinus", "BadgePercent", "BadgePlus", "Banknote", "BarChart",
  "BarChart2", "BarChart3", "BarChart4", "Battery", "BatteryCharging", "Bed",
  "Bell", "BellOff", "BellRing", "Bike", "Binary", "Bitcoin", "Bluetooth", "Bold",
  "Book", "BookMarked", "BookOpen", "Bookmark", "BookmarkCheck", "Bot", "Box",
  "Boxes", "Brain", "BrainCircuit", "Briefcase", "Brush", "Bug", "Building",
  "Building2", "Bus", "Cake", "Calculator", "Calendar", "CalendarCheck", "CalendarClock",
  "CalendarDays", "CalendarPlus", "CalendarRange", "Camera", "Car", "Cast", "Check",
  "CheckCheck", "CheckCircle", "CheckCircle2", "CheckSquare", "ChefHat", "ChevronDown",
  "ChevronFirst", "ChevronLast", "ChevronLeft", "ChevronRight", "ChevronUp", "ChevronsDown",
  "ChevronsLeft", "ChevronsRight", "ChevronsUp", "ChevronsUpDown", "Chrome", "Circle",
  "CircleAlert", "CircleCheck", "CircleDollarSign", "CircleDot", "CircleHelp", "CircleMinus",
  "CirclePause", "CirclePlay", "CirclePlus", "CircleStop", "CircleUser", "CircleX",
  "Clapperboard", "Clipboard", "ClipboardCheck", "ClipboardCopy", "ClipboardList", "Clock",
  "Cloud", "CloudDownload", "CloudLightning", "CloudOff", "CloudRain", "CloudSnow",
  "CloudSun", "CloudUpload", "Code", "Code2", "Coffee", "Cog", "Coins", "Columns",
  "Columns3", "Command", "Compass", "Component", "ConciergeBell", "Contact", "Container",
  "Cookie", "Copy", "CopyCheck", "Copyright", "CornerDownLeft", "CornerDownRight",
  "Cpu", "CreditCard", "Crop", "Crosshair", "Crown", "CupSoda", "Currency", "Database",
  "Delete", "Diamond", "Dice5", "Diff", "Disc", "Disc3", "DollarSign", "DoorOpen",
  "Dot", "Download", "DownloadCloud", "Droplet", "Droplets", "Dumbbell", "Ear",
  "Edit", "Edit2", "Edit3", "Ellipsis", "EllipsisVertical", "Equal", "Eraser", "Euro",
  "Expand", "ExternalLink", "Eye", "EyeOff", "Facebook", "Factory", "FastForward",
  "Feather", "Figma", "File", "FileArchive", "FileAudio", "FileCheck", "FileCode",
  "FileCode2", "FileDown", "FileEdit", "FileImage", "FileJson", "FileMinus", "FilePlus",
  "FileSearch", "FileSpreadsheet", "FileText", "FileUp", "FileVideo", "Files", "Film",
  "Filter", "Fingerprint", "Flame", "Flashlight", "FlaskConical", "Flower2", "Folder",
  "FolderCheck", "FolderClosed", "FolderGit2", "FolderKanban", "FolderOpen", "FolderPlus",
  "FolderSearch", "FolderTree", "Footprints", "Forklift", "Forward", "Frame", "Frown",
  "Fuel", "Fullscreen", "Gamepad", "Gamepad2", "Gauge", "Gavel", "Gem", "Ghost", "Gift",
  "GitBranch", "GitCommit", "GitCompare", "GitFork", "GitMerge", "GitPullRequest",
  "Github", "Gitlab", "Glasses", "Globe", "Globe2", "Goal", "Grab", "GraduationCap",
  "Grid", "Grid2x2", "Grid3x3", "Grip", "GripHorizontal", "GripVertical", "Hammer",
  "Hand", "HandCoins", "HandHeart", "Handshake", "HardDrive", "Hash", "Headphones",
  "Heart", "HeartHandshake", "HeartPulse", "HelpCircle", "Hexagon", "Highlighter",
  "History", "Home", "Hospital", "Hotel", "Hourglass", "House", "Image", "ImagePlus",
  "Images", "Import", "Inbox", "Infinity", "Info", "Instagram", "Italic", "Kanban",
  "Key", "KeyRound", "Keyboard", "Landmark", "Languages", "Laptop", "Laptop2", "Layers",
  "Layers2", "Layers3", "Layout", "LayoutDashboard", "LayoutGrid", "LayoutList",
  "LayoutPanelLeft", "LayoutTemplate", "Leaf", "Library", "LifeBuoy", "Lightbulb",
  "LineChart", "Link", "Link2", "Linkedin", "List", "ListChecks", "ListFilter",
  "ListOrdered", "ListPlus", "ListTodo", "ListTree", "Loader", "Loader2", "Locate",
  "LocateFixed", "Lock", "LockKeyhole", "LockOpen", "LogIn", "LogOut", "Luggage",
  "Magnet", "Mail", "MailCheck", "MailOpen", "MailPlus", "Mailbox", "Map", "MapPin",
  "MapPinned", "Maximize", "Maximize2", "Medal", "Megaphone", "Meh", "Menu", "Merge",
  "MessageCircle", "MessageSquare", "MessageSquarePlus", "MessagesSquare", "Mic",
  "MicOff", "Microscope", "Milestone", "Minimize", "Minimize2", "Minus", "MinusCircle",
  "Monitor", "MonitorCheck", "MonitorSmartphone", "Moon", "MoreHorizontal", "MoreVertical",
  "Mountain", "Mouse", "MousePointer", "MousePointerClick", "Move", "MoveDown",
  "MoveHorizontal", "MoveLeft", "MoveRight", "MoveUp", "Music", "Music2", "Navigation",
  "Navigation2", "Network", "Newspaper", "Notebook", "NotebookPen", "OctagonAlert",
  "Option", "Orbit", "Package", "PackageCheck", "PackageOpen", "PackagePlus",
  "PackageSearch", "PaintBucket", "Paintbrush", "Paintbrush2", "Palette", "PanelBottom",
  "PanelLeft", "PanelLeftClose", "PanelLeftOpen", "PanelRight", "Paperclip", "PartyPopper",
  "Pause", "PauseCircle", "PawPrint", "Pen", "PenLine", "PenTool", "Pencil", "Percent",
  "PersonStanding", "Phone", "PhoneCall", "PhoneForwarded", "PhoneIncoming", "PhoneOff",
  "PhoneOutgoing", "PieChart", "PiggyBank", "Pin", "PinOff", "Pipette", "Pizza",
  "Plane", "Play", "PlayCircle", "Plug", "PlugZap", "Plus", "PlusCircle", "PlusSquare",
  "Pocket", "Podcast", "Pointer", "PoundSterling", "Power", "PowerOff", "Presentation",
  "Printer", "Projector", "Puzzle", "QrCode", "Quote", "Radar", "Radio", "Receipt",
  "ReceiptText", "Recycle", "Redo", "Redo2", "RefreshCcw", "RefreshCw", "Repeat",
  "Reply", "Rewind", "Rocket", "RotateCcw", "RotateCw", "Route", "Router", "Rows",
  "Rss", "Ruler", "Save", "Scale", "Scan", "ScanLine", "ScanQrCode", "School",
  "Scissors", "ScreenShare", "ScrollText", "Search", "SearchCheck", "SearchCode",
  "Send", "SendHorizontal", "Server", "ServerCog", "Settings", "Settings2", "Share",
  "Share2", "Sheet", "Shield", "ShieldAlert", "ShieldCheck", "ShieldOff", "ShieldPlus",
  "Ship", "Shirt", "ShoppingBag", "ShoppingBasket", "ShoppingCart", "Shovel", "ShowerHead",
  "Shrink", "Shuffle", "Sidebar", "Signal", "Signpost", "Siren", "SkipBack", "SkipForward",
  "Skull", "Slack", "Slash", "Sliders", "SlidersHorizontal", "Smartphone", "Smile",
  "Snowflake", "Sofa", "SortAsc", "SortDesc", "Sparkle", "Sparkles", "Speaker", "Speech",
  "Split", "Sprout", "Square", "SquareCheck", "SquareCode", "SquarePen", "SquarePlus",
  "SquareTerminal", "Star", "StarHalf", "Stethoscope", "Sticker", "StickyNote", "StopCircle",
  "Store", "StretchHorizontal", "Strikethrough", "Subscript", "Sun", "SunDim", "SunMedium",
  "SunMoon", "Sunrise", "Sunset", "Superscript", "SwatchBook", "SwitchCamera", "Sword",
  "Syringe", "Table", "Table2", "Tablet", "Tag", "Tags", "Target", "Tent", "Terminal",
  "TerminalSquare", "TestTube", "TestTube2", "Text", "Thermometer", "ThumbsDown",
  "ThumbsUp", "Ticket", "Timer", "TimerReset", "ToggleLeft", "ToggleRight", "Tornado",
  "Touchpad", "TowerControl", "ToyBrick", "TrainFront", "Trash", "Trash2", "TreePine",
  "Trees", "Trello", "TrendingDown", "TrendingUp", "Triangle", "TriangleAlert", "Trophy",
  "Truck", "Tv", "Tv2", "Twitch", "Twitter", "Type", "Umbrella", "Underline", "Undo",
  "Undo2", "Unlink", "Unlock", "Upload", "UploadCloud", "Usb", "User", "UserCheck",
  "UserCog", "UserMinus", "UserPlus", "UserRound", "UserRoundCheck", "UserRoundPlus",
  "UserSearch", "UserX", "Users", "Users2", "UsersRound", "Utensils", "UtensilsCrossed",
  "UtilityPole", "Variable", "Vault", "Vegan", "VenetianMask", "Verified", "Vibrate",
  "Video", "VideoOff", "View", "Voicemail", "Volume", "Volume1", "Volume2", "VolumeX",
  "Vote", "Wallet", "Wallet2", "WalletCards", "Wallpaper", "Wand", "Wand2", "WandSparkles",
  "Warehouse", "Watch", "Waves", "Waypoints", "Webcam", "Webhook", "Weight", "Wheat",
  "Wifi", "WifiOff", "Wind", "Wine", "Workflow", "Wrench", "X", "XCircle", "XOctagon",
  "XSquare", "Youtube", "Zap", "ZapOff", "ZoomIn", "ZoomOut",
]);

/**
 * Alias sémantiques fréquemment inventés par les LLMs -> vraie icône `lucide-react`.
 */
const LUCIDE_SEMANTIC_ALIASES: Record<string, string> = {
  Cart: "ShoppingCart",
  CartIcon: "ShoppingCart",
  ShoppingCartIcon: "ShoppingCart",
  Bag: "ShoppingBag",
  BagIcon: "ShoppingBag",
  Dollar: "DollarSign",
  DollarIcon: "DollarSign",
  Money: "Banknote",
  MoneyIcon: "Banknote",
  Cash: "Banknote",
  CurrencyIcon: "DollarSign",
  Close: "X",
  CloseIcon: "X",
  Cancel: "X",
  CancelIcon: "X",
  Cross: "X",
  CrossIcon: "X",
  Remove: "Trash2",
  DeleteIcon: "Trash2",
  Bin: "Trash2",
  Graph: "BarChart3",
  Chart: "BarChart3",
  ChartBar: "BarChart3",
  ChartLine: "LineChart",
  ChartPie: "PieChart",
  ChartArea: "AreaChart",
  Analytics: "BarChart3",
  AnalyticsIcon: "BarChart3",
  Stats: "BarChart3",
  Dashboard: "LayoutDashboard",
  DashboardIcon: "LayoutDashboard",
  GridIcon: "LayoutGrid",
  Checkmark: "Check",
  CheckmarkIcon: "Check",
  Tick: "Check",
  TickIcon: "Check",
  Success: "CheckCircle2",
  SuccessIcon: "CheckCircle2",
  Error: "AlertCircle",
  ErrorIcon: "AlertCircle",
  Warning: "AlertTriangle",
  WarningIcon: "AlertTriangle",
  Danger: "AlertTriangle",
  Help: "HelpCircle",
  Question: "HelpCircle",
  QuestionMark: "HelpCircle",
  SparkleIcon: "Sparkles",
  Magic: "WandSparkles",
  MagicWand: "WandSparkles",
  Ai: "Sparkles",
  AiIcon: "Sparkles",
  Robot: "Bot",
  RobotIcon: "Bot",
  Profile: "User",
  ProfileIcon: "User",
  Account: "User",
  Avatar: "CircleUser",
  Team: "Users",
  People: "Users",
  Group: "Users",
  Notification: "Bell",
  Notifications: "Bell",
  Alert: "BellRing",
  Location: "MapPin",
  LocationIcon: "MapPin",
  PinIcon: "MapPin",
  Address: "MapPin",
  Email: "Mail",
  EmailIcon: "Mail",
  Envelope: "Mail",
  Chat: "MessageSquare",
  ChatIcon: "MessageSquare",
  Comment: "MessageCircle",
  Comments: "MessagesSquare",
  Message: "MessageSquare",
  Support: "LifeBuoy",
  Security: "ShieldCheck",
  Secure: "ShieldCheck",
  VerifiedIcon: "BadgeCheck",
  BadgeVerified: "BadgeCheck",
  Photo: "Image",
  Picture: "Image",
  Gallery: "Images",
  Document: "FileText",
  Doc: "FileText",
  Docs: "FileText",
  Pdf: "FileText",
  Export: "Download",
  Add: "Plus",
  AddIcon: "Plus",
  Create: "PlusCircle",
  New: "Plus",
  Refresh: "RefreshCw",
  Reload: "RefreshCw",
  Sync: "RefreshCw",
  Spinner: "Loader2",
  Loading: "Loader2",
  Tune: "SlidersHorizontal",
  Sort: "ArrowUpDown",
  Burger: "Menu",
  Hamburger: "Menu",
  Dots: "MoreHorizontal",
  DotsVertical: "MoreVertical",
  CreditCards: "CreditCard",
  Card: "CreditCard",
  Payment: "CreditCard",
  Billing: "Receipt",
  Invoice: "ReceiptText",
  Schedule: "Calendar",
  Date: "CalendarDays",
  Time: "Clock",
  Speed: "Gauge",
  Fast: "Zap",
  Lightning: "Zap",
  Fire: "Flame",
  Hot: "Flame",
  Growth: "TrendingUp",
  TrendUp: "TrendingUp",
  TrendDown: "TrendingDown",
  Design: "Palette",
  Theme: "Palette",
  Color: "Palette",
  Dark: "Moon",
  Light: "Sun",
  PlayVideo: "PlayCircle",
  Audio: "Volume2",
  Sound: "Volume2",
  Mute: "VolumeX",
  Visibility: "Eye",
  Hidden: "EyeOff",
  Food: "Utensils",
  Restaurant: "UtensilsCrossed",
  Chef: "ChefHat",
  Shop: "Store",
  Boutique: "Store",
  Delivery: "Truck",
  Shipping: "Truck",
  Flight: "Plane",
  Travel: "Plane",
  World: "Globe",
  Earth: "Globe",
  Web: "Globe",
  Education: "GraduationCap",
  SchoolIcon: "GraduationCap",
  Study: "BookOpen",
  Course: "BookOpen",
  Fitness: "Dumbbell",
  Health: "HeartPulse",
  Medical: "Stethoscope",
  Doctor: "Stethoscope",
  SignIn: "LogIn",
  SignOut: "LogOut",
  Logout: "LogOut",
  Login: "LogIn",
  Exit: "LogOut",
  Gear: "Settings",
  Prefs: "Settings",
  Preferences: "Settings2",
  EditPencil: "Pencil",
  Write: "PenLine",
  LinkIcon: "Link",
  External: "ExternalLink",
  OpenNew: "ExternalLink",
  CopyIcon: "Copy",
  ClipboardIcon: "Clipboard",
  FolderIcon: "Folder",
  CodeIcon: "Code2",
  TerminalIcon: "Terminal",
  DatabaseIcon: "Database",
  ServerIcon: "Server",
  CloudIcon: "Cloud",
  BriefcaseIcon: "Briefcase",
  BuildingIcon: "Building2",
  HouseIcon: "Home",
  CheckBadge: "BadgeCheck",
  CheckBadgeIcon: "BadgeCheck",
  RocketLaunch: "Rocket",
  RocketLaunchIcon: "Rocket",
  ArrowTrendingUp: "TrendingUp",
  ArrowTrendingDown: "TrendingDown",
  DocumentText: "FileText",
  DocumentTextIcon: "FileText",
  ShieldLock: "ShieldCheck",
  HeartFilled: "Heart",
  StarFilled: "Star",
};

function levenshtein(a: string, b: string): number {
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;
  const prev = new Array<number>(bl + 1);
  const curr = new Array<number>(bl + 1);
  for (let j = 0; j <= bl; j++) prev[j] = j;
  for (let i = 1; i <= al; i++) {
    curr[0] = i;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= bl; j++) prev[j] = curr[j];
  }
  return prev[bl];
}

/**
 * Résout une icône `lucide-react` potentiellement inventée vers la vraie icône la plus proche.
 * Retourne `null` si le nom est déjà valide ou s'il s'agit d'un type (`LucideIcon`, `LucideProps`).
 */
export function resolveClosestLucideIcon(rawName: string): string | null {
  const name = String(rawName || "").trim();
  if (!name) return null;
  if (
    KNOWN_LUCIDE_ICONS.has(name) ||
    name === "LucideIcon" ||
    name === "LucideProps" ||
    name === "createLucideIcon" ||
    name === "icons"
  ) {
    return null;
  }

  // 1. Alias sémantique direct
  if (LUCIDE_SEMANTIC_ALIASES[name]) {
    return LUCIDE_SEMANTIC_ALIASES[name];
  }

  // 2. Suppression du suffixe "Icon" fréquemment ajouté par les LLMs (ex: `SearchIcon` -> `Search`)
  if (name.endsWith("Icon") && name.length > 4) {
    const stripped = name.slice(0, -4);
    if (KNOWN_LUCIDE_ICONS.has(stripped)) return stripped;
    if (LUCIDE_SEMANTIC_ALIASES[stripped]) return LUCIDE_SEMANTIC_ALIASES[stripped];
  }

  // 3. Correspondance insensible à la casse
  const lower = name.toLowerCase();
  const strippedLower = lower.endsWith("icon") && lower.length > 4 ? lower.slice(0, -4) : lower;
  for (const valid of KNOWN_LUCIDE_ICONS) {
    if (valid.toLowerCase() === lower || valid.toLowerCase() === strippedLower) {
      return valid;
    }
  }

  // 4. Ne JAMAIS corrompre par Levenshtein une vraie icône Lucide 0.468 hors de notre sous-ensemble
  // (ex: FolderPen, CalendarX, SearchX, PackageX, ShieldX, Columns2, PiggyBank, UtensilsCrossed...).
  // Appliquer le fuzzy uniquement si le nom porte le suffixe halluciné "Icon" (ex: ShoppingBagIcon).
  if (name.endsWith("Icon") && name.length > 4) {
    let bestMatch: string | null = null;
    let bestScore = Infinity;
    for (const valid of KNOWN_LUCIDE_ICONS) {
      const vl = valid.toLowerCase();
      const dist = levenshtein(strippedLower, vl);
      if (dist < bestScore) {
        bestScore = dist;
        bestMatch = valid;
      }
    }
    return bestMatch && bestScore <= 4 ? bestMatch : "Sparkles";
  }
  return null;
}

/**
 * Répare à la volée tous les imports d'icônes inexistantes depuis `lucide-react`
 * en gardant le nom local via alias (`RealIcon as HallucinatedName`) ou en
 * remplaçant proprement pour garantir 0 erreur TS2305/Vite !
 */
export function repairLucideIconsInCode(code: string): { code: string; repairs: string[] } {
  if (!code || !code.includes("lucide-react")) {
    return { code, repairs: [] };
  }

  const repairs: string[] = [];
  const lucideImportRegex = /import\s*\{([^}]+)\}\s*from\s*(['"])lucide-react\2\s*;?/g;

  const updated = code.replace(lucideImportRegex, (fullMatch, inner: string, quote: string) => {
    const rawItems = inner
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const seenLocalNames = new Set<string>();
    const rebuilt: string[] = [];

    for (const item of rawItems) {
      // Conserver `type LucideIcon` tel quel
      if (/^type\s+/.test(item)) {
        if (!seenLocalNames.has(item)) {
          seenLocalNames.add(item);
          rebuilt.push(item);
        }
        continue;
      }

      const aliasMatch = /^([A-Za-z0-9_]+)\s+as\s+([A-Za-z0-9_]+)$/.exec(item);
      const importedName = aliasMatch ? aliasMatch[1] : item;
      const localName = aliasMatch ? aliasMatch[2] : item;

      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(importedName)) {
        rebuilt.push(item);
        continue;
      }

      if (seenLocalNames.has(localName)) {
        // Déduplication silencieuse (évite TS2300 Duplicate identifier)
        continue;
      }
      seenLocalNames.add(localName);

      const replacement = resolveClosestLucideIcon(importedName);
      if (replacement) {
        repairs.push(`lucide-react: ${importedName} → ${replacement}`);
        // Utiliser `RealIcon as LocalName` préserve 100 % des usages JSX/props sans casser le reste du fichier !
        rebuilt.push(replacement === localName ? replacement : `${replacement} as ${localName}`);
      } else {
        rebuilt.push(aliasMatch ? `${importedName} as ${localName}` : importedName);
      }
    }

    if (rebuilt.length === 0) return "";
    const hadSemicolon = fullMatch.trimEnd().endsWith(";");
    return `import { ${rebuilt.join(", ")} } from ${quote}lucide-react${quote}${hadSemicolon ? ";" : ""}`;
  });

  return { code: updated, repairs };
}

/**
 * Auto-ajoute les hooks React utilisés dans le fichier (`useState`, `useEffect`,
 * `useMemo`, `useCallback`, `useRef`, `useReducer`) s'ils ont été oubliés dans `import ... from "react"`.
 */
export function repairMissingReactHookImports(relPath: string, code: string): { code: string; addedHooks: string[] } {
  if (!/\.(tsx?|jsx?)$/i.test(relPath)) return { code, addedHooks: [] };

  // Retirer les commentaires pour éviter les faux positifs dans les commentaires
  const strippedComments = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const HOOKS = [
    "useState",
    "useEffect",
    "useMemo",
    "useCallback",
    "useRef",
    "useReducer",
    "useContext",
    "createContext",
    "useId",
    "useLayoutEffect",
  ];
  const usedHooks = HOOKS.filter((h) => {
    // Supporte les appels directs et génériques imbriqués (ex: useState<Map<string, number>>(new Map()))
    const callRe = new RegExp(`(?<![.\\w])${h}\\s*(?:<[\\s\\S]{1,120}?>)?\\s*\\(`);
    return callRe.test(strippedComments);
  });
  if (usedHooks.length === 0) return { code, addedHooks: [] };

  // Repérer TOUS les imports depuis 'react' (y compris multi-lignes) sans confondre `import type`
  const reactImportRe = /^[ \t]*import\s+(type\s+)?([\s\S]*?)\s+from\s+(['"])react\3\s*;?/gm;
  const alreadyImported = new Set<string>();
  let hasDefaultReactImport = false;
  let valueImportMatch: { index: number; fullImport: string; clause: string; quote: string } | null = null;

  let m: RegExpExecArray | null;
  while ((m = reactImportRe.exec(code)) !== null) {
    const isTypeOnly = Boolean(m[1]);
    const clause = m[2].trim();
    const quote = m[3];
    if (!isTypeOnly) {
      if (/^[A-Za-z_$][\w$]*/.test(clause) && !clause.startsWith("{") && !clause.startsWith("*")) {
        hasDefaultReactImport = true;
      }
      if (!valueImportMatch) {
        valueImportMatch = { index: m.index, fullImport: m[0], clause, quote };
      }
    }
    const braceMatch = /\{([\s\S]*?)\}/.exec(clause);
    if (braceMatch) {
      for (const token of braceMatch[1].split(",")) {
        const cleaned = token.trim().replace(/^type\s+/, "");
        if (!cleaned) continue;
        const asParts = cleaned.split(/\s+as\s+/);
        alreadyImported.add((asParts[1] || asParts[0] || "").trim());
      }
    }
  }

  const missing = usedHooks.filter(
    (h) => !alreadyImported.has(h) && !new RegExp(`\\b(?:function|const|let|var)\\s+${h}\\b`).test(strippedComments)
  );
  if (missing.length === 0) return { code, addedHooks: [] };

  if (valueImportMatch) {
    const { index, fullImport, clause, quote } = valueImportMatch;
    const semi = fullImport.trimEnd().endsWith(";") ? ";" : "";
    let replacementImport = fullImport;

    if (clause.includes("{")) {
      replacementImport = fullImport.replace(/\{([\s\S]*?)\}/, (_all, inner: string) => {
        const trimmed = inner.trim().replace(/,\s*$/, "");
        const isMultiline = inner.includes("\n");
        if (!trimmed) return `{ ${missing.join(", ")} }`;
        if (isMultiline) {
          return `{\n  ${trimmed},\n  ${missing.join(", ")},\n}`;
        }
        return `{ ${trimmed}, ${missing.join(", ")} }`;
      });
    } else if (/^\*\s+as\s+/.test(clause)) {
      replacementImport = `${fullImport}\nimport { ${missing.join(", ")} } from ${quote}react${quote};`;
    } else {
      replacementImport = `import ${clause}, { ${missing.join(", ")} } from ${quote}react${quote}${semi}`;
    }

    return {
      code: code.slice(0, index) + replacementImport + code.slice(index + fullImport.length),
      addedHooks: missing,
    };
  }

  const prefix = hasDefaultReactImport
    ? `import { ${missing.join(", ")} } from "react";\n`
    : `import React, { ${missing.join(", ")} } from "react";\n`;
  return {
    code: `${prefix}${code}`,
    addedHooks: missing,
  };
}

/**
 * Déduplique les identifiants répétés dans un même `import { A, B, A } from "..."`
 * (y compris `import Default, { A, A }` et collisions d'alias locaux).
 */
export function deduplicateNamedImports(code: string): string {
  return code.replace(
    /^([ \t]*import\s+(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?)\{([^}]+)\}(\s*from\s*(['"][^'"]+['"])\s*;?)/gm,
    (full, head: string, inner: string, tail: string) => {
      const items = inner
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const seenLocal = new Set<string>();
      const out: string[] = [];
      for (const it of items) {
        const cleaned = it.replace(/^type\s+/, "").trim();
        const parts = cleaned.split(/\s+as\s+/);
        const localName = (parts[1] || parts[0] || it).trim();
        if (seenLocal.has(localName)) continue;
        seenLocal.add(localName);
        out.push(it);
      }
      if (out.length === items.length) return full;
      return `${head}{ ${out.join(", ")} }${tail}`;
    }
  );
}

const PREINSTALLED_TEMPLATE_PACKAGES = new Set<string>([
  "react",
  "react-dom",
  "lucide-react",
  "framer-motion",
  "recharts",
  "clsx",
  "tailwind-merge",
]);

/**
 * Détecte les packages npm tiers importés dans un fichier TS/TSX qui ne font pas
 * partie du socle pré-installé du Template Doré.
 */
export function detectUninstalledNpmImports(
  relPath: string,
  code: string,
  installedPackageNames?: Set<string>
): string[] {
  if (!/\.(tsx?|jsx?)$/i.test(relPath)) return [];
  const allowed = installedPackageNames || PREINSTALLED_TEMPLATE_PACKAGES;
  const missing = new Set<string>();
  // Ancré strictement sur la grammaire ES import / export-from / dynamic import / require (jamais sur de la prose JSX)
  const patterns: RegExp[] = [
    // import "pkg"
    /^[ \t]*import\s+(['"])([@a-zA-Z0-9._/-]+)\1/gm,
    // import X / { A, B } / * as X / X, { A } from "pkg"
    /^[ \t]*import\s+(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?(?:\*\s+as\s+[A-Za-z_$][\w$]*|\{[^}]*\}|[A-Za-z_$][\w$]*)\s+from\s+(['"])([@a-zA-Z0-9._/-]+)\1/gm,
    // export * / export * as X / export { A, B } from "pkg"
    /^[ \t]*export\s+(?:type\s+)?(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\})\s+from\s+(['"])([@a-zA-Z0-9._/-]+)\1/gm,
    // import("pkg") / require("pkg")
    /(?:\bimport|\brequire)\s*\(\s*(['"])([@a-zA-Z0-9._/-]+)\1\s*\)/gm,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      const spec = m[2].trim();
      if (!spec || spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("@/") || spec.startsWith("node:")) {
        continue;
      }
      const pkgName = spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : spec.split("/")[0];
      if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(pkgName)) continue;
      if (!allowed.has(pkgName) && !PREINSTALLED_TEMPLATE_PACKAGES.has(pkgName)) {
        missing.add(pkgName);
      }
    }
  }
  return Array.from(missing);
}

export interface CompositeAutofixResult {
  content: string;
  fixes: string[];
  missingPackages: string[];
}

export interface CompositeAutofixOptions {
  /**
   * Mettre à `true` pour les fragments partiels (`edit_file` / `multi_edit`) afin
   * de ne JAMAIS injecter `import React, { useState } from "react";` en plein milieu d'un composant.
   */
  isPartialSnippet?: boolean;
}

const NODE_BUILTIN_MODULES = new Set<string>([
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console", "constants",
  "crypto", "dgram", "diagnostics_channel", "dns", "domain", "events", "fs", "http",
  "http2", "https", "inspector", "module", "net", "os", "path", "perf_hooks", "process",
  "punycode", "querystring", "readline", "repl", "stream", "string_decoder", "sys",
  "timers", "tls", "trace_events", "tty", "url", "util", "v8", "vm", "wasi",
  "worker_threads", "zlib",
]);

const NPM_SAFE_PACKAGE_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

/**
 * Filtre et valide strictement les noms de packages npm avant un `npm install` automatique
 * (anti-injection shell, bloque les built-ins Node.js, déduplique et limite à 4 packages).
 */
export function sanitizeAutoInstallPackages(packages: string[], maxCount = 4): string[] {
  const seen = new Set<string>();
  const safe: string[] = [];
  for (const raw of packages || []) {
    const name = String(raw || "").trim();
    if (!name || name.length > 80) continue;
    if (name.startsWith("-") || name.startsWith(".") || name.includes("..")) continue;
    if (!NPM_SAFE_PACKAGE_RE.test(name)) continue;
    const baseName = name.startsWith("@") ? name : name.split("/")[0];
    if (NODE_BUILTIN_MODULES.has(baseName)) continue;
    if (PREINSTALLED_TEMPLATE_PACKAGES.has(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    safe.push(name);
    if (safe.length >= maxCount) break;
  }
  return safe;
}

/**
 * Pipeline d'autofix déterministe ultra-rapide (< 5 ms) exécuté avant chaque écriture sur disque.
 */
export function runCompositeCodeAutofix(
  relPath: string,
  rawContent: string,
  installedPackageNames?: Set<string>,
  options?: CompositeAutofixOptions
): CompositeAutofixResult {
  const isPartialSnippet = Boolean(options?.isPartialSnippet);
  const fixes: string[] = [];
  let content = autoFixTypeScriptImports(relPath, rawContent);
  if (content !== rawContent) {
    fixes.push("imports relatifs normalisés vers @/ ou ./images/");
  }

  if (/\.(tsx?|jsx?)$/i.test(relPath) && !relPath.startsWith("src/components/ui/")) {
    const iconRes = repairLucideIconsInCode(content);
    content = iconRes.code;
    if (iconRes.repairs.length > 0) {
      fixes.push(...iconRes.repairs);
    }

    // Ne JAMAIS injecter un `import React, { useState } from "react";` dans un snippet partiel (edit_file/multi_edit)
    if (!isPartialSnippet) {
      const hookRes = repairMissingReactHookImports(relPath, content);
      content = hookRes.code;
      if (hookRes.addedHooks.length > 0) {
        fixes.push(`hooks React auto-importés : ${hookRes.addedHooks.join(", ")}`);
      }
    }

    const deduped = deduplicateNamedImports(content);
    if (deduped !== content) {
      content = deduped;
      fixes.push("imports nommés dédupliqués");
    }
  }

  const missingPackages = detectUninstalledNpmImports(relPath, content, installedPackageNames);
  return { content, fixes, missingPackages };
}

// ============================================================================
// 1B. SÉLECTION DYNAMIQUE DES OUTILS SELON LE MODE & LA PERMISSION
// ============================================================================

const PLAN_MODE_TOOLS = new Set<string>([
  "list_files",
  "search_code",
  "read_file",
  "spawn_subagent",
  "load_skill",
  "todo_write",
  "ask_user",
  "exit_plan_mode",
  "update_memory",
  "finish",
]);

const PYTHON_MODE_TOOLS = new Set<string>([
  "list_files",
  "search_code",
  "read_file",
  "write_file",
  "edit_file",
  "multi_edit",
  "delete_file",
  "run_command",
  "todo_write",
  "ask_user",
  "update_memory",
  "finish",
]);

const LITE_FIX_MODE_TOOLS = new Set<string>([
  "list_files",
  "search_code",
  "read_file",
  "write_file",
  "edit_file",
  "multi_edit",
  "delete_file",
  "typecheck",
  "run_command",
  "get_server_logs",
  "start_preview",
  "inspect_and_test_preview",
  "todo_write",
  "ask_user",
  "finish",
]);

/**
 * Élague dynamiquement les schémas d'outils envoyés au LLM selon le mode actif
 * (plan / python / lite / fix / agent) pour réduire la latence, économiser ~35-55 %
 * de tokens d'outils et empêcher les appels d'outils hors-sujet.
 */
export function selectToolsForSession<T extends MinimalToolSpec>(
  allTools: T[],
  opts: { mode?: string; permissionMode?: string; isPurePython?: boolean }
): T[] {
  const mode = String(opts.mode || "agent").toLowerCase();
  const permissionMode = String(opts.permissionMode || "full_auto").toLowerCase();
  const isPurePython = Boolean(opts.isPurePython);

  return allTools.filter((tool) => {
    // Toujours préserver les outils MCP découverts dynamiquement
    if (tool.name.startsWith("mcp__")) return true;

    if (permissionMode === "plan" || mode === "plan") {
      return PLAN_MODE_TOOLS.has(tool.name);
    }
    if (isPurePython) {
      return PYTHON_MODE_TOOLS.has(tool.name);
    }
    if (mode === "lite" || mode === "fix") {
      return LITE_FIX_MODE_TOOLS.has(tool.name);
    }
    // En mode agent standard, masquer `exit_plan_mode` qui n'a de sens qu'en mode Plan
    return tool.name !== "exit_plan_mode";
  });
}

// ============================================================================
// 2. RAG DYNAMIQUE DE RECETTES DE CODE VÉRIFIÉES (DYNAMIC SYSTEM PROMPT V2)
// ============================================================================

interface DynamicCodeRecipe {
  id: string;
  title: string;
  trigger: RegExp;
  snippet: string;
}

const VERIFIED_CODE_RECIPES: DynamicCodeRecipe[] = [
  {
    id: "recharts-analytics",
    title: "Recette Recharts TypeScript 0-erreur (AreaChart / BarChart / PieChart)",
    trigger: /\b(finance|dashboard|tableau de bord|analytics|analytique|graphique|chart|portefeuille|portfolio|revenu|mrr|budget|statistique|kpi|ventes|tr[eé]sorerie|crypto|banque|novara)\b/i,
    snippet: `- Toujours envelopper chaque graphique dans \`<div className="h-[260px] w-full"><ResponsiveContainer width="100%" height="100%">...</ResponsiveContainer></div>\`.
- Pour un \`AreaChart\` premium : \`<defs><linearGradient id="brandArea" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.38} /><stop offset="95%" stopColor="var(--brand-primary)" stopOpacity={0} /></linearGradient></defs>\` + \`<Area type="monotone" dataKey="value" stroke="var(--brand-primary)" strokeWidth={2.5} fill="url(#brandArea)" />\`.
- Tooltip compatible thème sombre/clair : \`<Tooltip contentStyle={{ backgroundColor: "var(--brand-surface)", borderColor: "var(--brand-border)", borderRadius: 12, color: "var(--brand-ink)" }} />\`.
- Ne jamais passer de prop inconnue ou typer manuellement le formatter en string strict : utilise \`formatter={(v: unknown) => [String(v ?? ""), "Montant"]}\`.`,
  },
  {
    id: "ecommerce-cart-drawer",
    title: "Recette E-Commerce / Panier & Filtres Live",
    trigger: /\b(boutique|e-?commerce|shop|store|panier|produit|catalogue|commande|marketplace|alibaba|amazon|mode|v[eê]tement|v[eé]ora|restaurant|menu|plat)\b/i,
    snippet: `- État panier persisté \`localStorage\` (\`try/catch\`) : \`Array<{ item: Product; quantity: number; variant?: string }>\`.
- Barre de filtres réactive : \`category\` via \`<Tabs />\`, recherche via \`<Input />\`, tri (\`populaire | prix-asc | prix-desc\`), et \`<EmptyState onAction={resetFilters} />\` si 0 résultat.
- Clic produit → \`<Modal />\` détail (choix taille/quantité + bouton Ajouter) ; bouton Panier en header → \`<Drawer side="right" />\` avec code promo fonctionnel (\`BIENVENUE10\`), total live et validation via \`toast.show("Commande confirmée !", "success")\`.`,
  },
  {
    id: "sortable-data-table",
    title: "Recette Table Métier Triable, Filtrable & CRUD Modal",
    trigger: /\b(crm|erp|clients|factur|utilisateurs|employ[eé]s|[eé]l[eè]ves|notes|stock|inventaire|commandes|transactions|tableau|table|liste|suivi|admin|gestion)\b/i,
    snippet: `- Utilise \`useMemo\` pour combiner recherche texte, filtre de statut (\`<Tabs />\`) et tri ascendant/descendant sur colonne numérique/date.
- Affiche chaque statut avec \`<Badge variant="success"|"warning"|"danger"|"info" dot />\`, les montants en \`font-mono tabular-nums\`, et un bouton \`+ Nouveau\` ouvrant une \`<Modal />\` qui ajoute réellement la ligne dans l'état + \`localStorage\` + \`<ToastBanner />\`.`,
  },
  {
    id: "interactive-forms-booking",
    title: "Recette Formulaire / Réservation / Devis Validé",
    trigger: /\b(formulaire|contact|devis|r[eé]servation|booking|rendez-vous|inscription|h[oô]tel|villa|airbnb|voyage|cabinet|clinique)\b/i,
    snippet: `- Validation inline claire par champ (nom, email \`/@/\`, date/options) sans jamais utiliser \`window.alert()\`.
- Calculateur dynamique en temps réel (ex: nuits × tarif ou options de devis) affiché dans une \`<GlassCard />\` récapitulative + sauvegarde de la demande dans l'historique local (\`localStorage\`) + confirmation \`<ToastBanner />\`.`,
  },
  {
    id: "kanban-workflow",
    title: "Recette Kanban / Gestion de Tâches Interactive",
    trigger: /\b(kanban|t[aâ]che|todo|projet|sprint|backlog|workflow|pipeline|roadmap|planning|calendrier)\b/i,
    snippet: `- Colonnes statut (\`À faire | En cours | En revue | Terminé\`) avec compteur dynamique, bouton d'avancement en 1 clic (\`→\`) sur chaque carte, filtres priorité (\`Haute | Moyenne | Basse\`), barre de progression globale et création rapide via \`<Modal />\`.`,
  },
];

/**
 * Sélectionne dynamiquement 1 à 2 recettes de code vérifiées adaptées au prompt.
 */
export function selectDynamicCodeRecipes(prompt: string): string {
  const text = String(prompt || "");
  if (!text.trim()) return "";
  const matched = VERIFIED_CODE_RECIPES.filter((r) => r.trigger.test(text)).slice(0, 2);
  if (matched.length === 0) return "";
  return matched.map((r) => `### ${r.title}\n${r.snippet}`).join("\n\n");
}

// ============================================================================
// 3. MOTEUR `.dkd/ignore` (COMPATIBLE `.bolt/ignore`) — CONTEXT ENGINEERING
// ============================================================================

export interface DkdIgnoreRules {
  ignorePatterns: Array<{ pattern: string; negated: boolean; regex: RegExp }>;
  lockedPatterns: Array<{ pattern: string; regex: RegExp }>;
}

function ignoreGlobToRegex(rawPattern: string): RegExp {
  const cleaned = rawPattern.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  const isDir = cleaned.endsWith("/");
  const base = isDir ? cleaned.slice(0, -1) : cleaned;
  const escaped = base
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "___DOUBLE_STAR___")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/___DOUBLE_STAR___/g, ".*");
  if (isDir) {
    return new RegExp(`^(?:.*/)?${escaped}(?:/.*)?$`, "i");
  }
  if (!base.includes("/")) {
    return new RegExp(`^(?:.*/)?${escaped}$`, "i");
  }
  return new RegExp(`^${escaped}$`, "i");
}

/**
 * Parse un fichier `.dkd/ignore` (ou `.bolt/ignore`).
 * Syntaxe supportée :
 *  - `# commentaire`
 *  - `dossier/` ou `src/legacy/**` ou `*.sql` -> exclu du contexte LLM
 *  - `!src/legacy/keep.ts` -> ré-inclus
 *  - `@lock src/index.css` -> verrouillé en écriture contre toute modification agent
 */
export function parseDkdIgnoreRules(rawContent: string | undefined | null): DkdIgnoreRules {
  const ignorePatterns: DkdIgnoreRules["ignorePatterns"] = [];
  const lockedPatterns: DkdIgnoreRules["lockedPatterns"] = [];
  if (!rawContent || !rawContent.trim()) {
    return { ignorePatterns, lockedPatterns };
  }

  for (const rawLine of rawContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (/^@lock\s+/i.test(line)) {
      const pattern = line.replace(/^@lock\s+/i, "").trim();
      if (pattern) {
        lockedPatterns.push({ pattern, regex: ignoreGlobToRegex(pattern) });
      }
      continue;
    }

    const negated = line.startsWith("!");
    const pattern = negated ? line.slice(1).trim() : line;
    if (!pattern) continue;
    ignorePatterns.push({
      pattern,
      negated,
      regex: ignoreGlobToRegex(pattern),
    });
  }

  return { ignorePatterns, lockedPatterns };
}

export function isPathIgnoredByDkdIgnore(relPath: string, rules: DkdIgnoreRules): boolean {
  const clean = normalizeWorkspaceRelPath(relPath);
  if (!clean || rules.ignorePatterns.length === 0) return false;
  let ignored = false;
  for (const rule of rules.ignorePatterns) {
    if (rule.regex.test(clean)) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}

export function isPathLockedByDkdIgnore(relPath: string, rules: DkdIgnoreRules): boolean {
  const clean = normalizeWorkspaceRelPath(relPath);
  if (!clean || rules.lockedPatterns.length === 0) return false;
  return rules.lockedPatterns.some((r) => r.regex.test(clean));
}

export function filterWorkspaceFilesByDkdIgnore(
  files: Record<string, string>,
  rules: DkdIgnoreRules
): { visible: Record<string, string>; ignoredCount: number } {
  if (rules.ignorePatterns.length === 0) {
    return { visible: files, ignoredCount: 0 };
  }
  const visible: Record<string, string> = {};
  let ignoredCount = 0;
  for (const [k, v] of Object.entries(files || {})) {
    if (isPathIgnoredByDkdIgnore(k, rules)) {
      ignoredCount++;
    } else {
      visible[k] = v;
    }
  }
  return { visible, ignoredCount };
}
