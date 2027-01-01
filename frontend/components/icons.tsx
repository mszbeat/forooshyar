import type { ComponentType, SVGProps } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  BellRing,
  Blocks,
  BotMessageSquare,
  Check,
  ChevronDown,
  ChevronLeft,
  CircleAlert,
  CircleCheck,
  CircleUserRound,
  Clock3,
  Command,
  Copy,
  Crown,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  Gift,
  GraduationCap,
  HeartHandshake,
  Info,
  Instagram,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  List,
  LockKeyhole,
  LogOut,
  Menu,
  MessageSquareLock,
  MessagesSquare,
  Minus,
  Moon,
  Package,
  PackageOpen,
  PanelsTopLeft,
  PencilLine,
  Plus,
  ReceiptText,
  RefreshCw,
  Reply,
  Search,
  Send,
  SendHorizontal,
  Settings2,
  ShieldCheck,
  Star,
  Store,
  Sun,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  UsersRound,
  WalletCards,
  X,
  Zap,
} from '@/components/glyphs';

type GlyphProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string };

function icon(Glyph: ComponentType<GlyphProps>) {
  return function Icon({ size = 18, className = '', ...props }: GlyphProps) {
    return (
      <Glyph size={size} strokeWidth={1.65} aria-hidden="true" className={`ico ${className}`} {...props} />
    );
  };
}

export const IconDashboard = icon(LayoutDashboard);
export const IconBox = icon(PackageOpen);
export const IconTag = icon(Tag);
export const IconUpload = icon(FileUp);
export const IconSparkles = icon(BotMessageSquare);
export const IconSettings = icon(Settings2);
export const IconInstagram = icon(Instagram);
export const IconChat = icon(MessagesSquare);
export const IconUsers = icon(UsersRound);
export const IconLogout = icon(LogOut);
export const IconSearch = icon(Search);
export const IconPlus = icon(Plus);
export const IconMinus = icon(Minus);
export const IconCheck = icon(Check);
export const IconCheckCircle = icon(CircleCheck);
export const IconGift = icon(Gift);
export const IconCrown = icon(Crown);
export const IconGraduationCap = icon(GraduationCap);
export const IconX = icon(X);
export const IconChevronDown = icon(ChevronDown);
export const IconChevronLeft = icon(ChevronLeft);
export const IconArrowLeft = icon(ArrowLeft);
export const IconArrowRight = icon(ArrowRight);
export const IconAlert = icon(TriangleAlert);
export const IconAlertCircle = icon(CircleAlert);
export const IconTrendUp = icon(TrendingUp);
export const IconTrendDown = icon(TrendingDown);
export const IconMoney = icon(Banknote);
export const IconWallet = icon(WalletCards);
export const IconPackage = icon(Package);
export const IconBell = icon(BellRing);
export const IconMenu = icon(Menu);
export const IconEdit = icon(PencilLine);
export const IconTrash = icon(Trash2);
export const IconCopy = icon(Copy);
export const IconExternal = icon(ExternalLink);
export const IconClock = icon(Clock3);
export const IconReply = icon(Reply);
export const IconSend = icon(SendHorizontal);
export const IconTelegram = icon(Send);
export const IconLock = icon(LockKeyhole);
export const IconRefresh = icon(RefreshCw);
export const IconShield = icon(ShieldCheck);
export const IconBolt = icon(Zap);
export const IconFile = icon(FileText);
export const IconDownload = icon(Download);
export const IconStore = icon(Store);
export const IconGrid = icon(LayoutGrid);
export const IconList = icon(List);
export const IconEye = icon(Eye);
export const IconInfo = icon(Info);
export const IconLogo = icon(HeartHandshake);
export const IconSun = icon(Sun);
export const IconMoon = icon(Moon);
export const IconArrowUpRight = icon(ArrowUpRight);
export const IconLayers = icon(Layers);
export const IconCommand = icon(Command);
export const IconStar = icon(Star);
export const IconReceipt = icon(ReceiptText);
export const IconDatabase = icon(Database);
export const IconPlans = icon(PanelsTopLeft);
export const IconAccount = icon(CircleUserRound);
export const IconOtp = icon(MessageSquareLock);
export const IconIntegration = icon(Blocks);
