<script lang="ts" module>
  import Archive from '@lucide/svelte/icons/archive';
  import Armchair from '@lucide/svelte/icons/armchair';
  import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
  import Baby from '@lucide/svelte/icons/baby';
  import Backpack from '@lucide/svelte/icons/backpack';
  import Bath from '@lucide/svelte/icons/bath';
  import BatteryCharging from '@lucide/svelte/icons/battery-charging';
  import Bed from '@lucide/svelte/icons/bed';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Box from '@lucide/svelte/icons/box';
  import Briefcase from '@lucide/svelte/icons/briefcase';
  import Broom from '@lucide/svelte/icons/broom';
  import Cable from '@lucide/svelte/icons/cable';
  import Camera from '@lucide/svelte/icons/camera';
  import Car from '@lucide/svelte/icons/car';
  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import Clock from '@lucide/svelte/icons/clock';
  import CloudOff from '@lucide/svelte/icons/cloud-off';
  import Coffee from '@lucide/svelte/icons/coffee';
  import CookingPot from '@lucide/svelte/icons/cooking-pot';
  import Cpu from '@lucide/svelte/icons/cpu';
  import DoorOpen from '@lucide/svelte/icons/door-open';
  import Download from '@lucide/svelte/icons/download';
  import Drill from '@lucide/svelte/icons/drill';
  import Dumbbell from '@lucide/svelte/icons/dumbbell';
  import Eye from '@lucide/svelte/icons/eye';
  import Fan from '@lucide/svelte/icons/fan';
  import FileText from '@lucide/svelte/icons/file-text';
  import Flashlight from '@lucide/svelte/icons/flashlight';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Footprints from '@lucide/svelte/icons/footprints';
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import Gift from '@lucide/svelte/icons/gift';
  import Glasses from '@lucide/svelte/icons/glasses';
  import Guitar from '@lucide/svelte/icons/guitar';
  import Hammer from '@lucide/svelte/icons/hammer';
  import HardDrive from '@lucide/svelte/icons/hard-drive';
  import Headphones from '@lucide/svelte/icons/headphones';
  import HeartPulse from '@lucide/svelte/icons/heart-pulse';
  import Home from '@lucide/svelte/icons/home';
  import Image from '@lucide/svelte/icons/image';
  import Inbox from '@lucide/svelte/icons/inbox';
  import KeyRound from '@lucide/svelte/icons/key-round';
  import Lamp from '@lucide/svelte/icons/lamp';
  import Laptop from '@lucide/svelte/icons/laptop';
  import Layers from '@lucide/svelte/icons/layers';
  import LayoutTemplate from '@lucide/svelte/icons/layout-template';
  import Lightbulb from '@lucide/svelte/icons/lightbulb';
  import Lock from '@lucide/svelte/icons/lock';
  import LogOut from '@lucide/svelte/icons/log-out';
  import Luggage from '@lucide/svelte/icons/luggage';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import Maximize2 from '@lucide/svelte/icons/maximize-2';
  import Minus from '@lucide/svelte/icons/minus';
  import Monitor from '@lucide/svelte/icons/monitor';
  import Notebook from '@lucide/svelte/icons/notebook';
  import Package from '@lucide/svelte/icons/package';
  import PaintRoller from '@lucide/svelte/icons/paint-roller';
  import Palette from '@lucide/svelte/icons/palette';
  import PawPrint from '@lucide/svelte/icons/paw-print';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Pill from '@lucide/svelte/icons/pill';
  import Plug from '@lucide/svelte/icons/plug';
  import Plus from '@lucide/svelte/icons/plus';
  import Printer from '@lucide/svelte/icons/printer';
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Refrigerator from '@lucide/svelte/icons/refrigerator';
  import Router from '@lucide/svelte/icons/router';
  import Scissors from '@lucide/svelte/icons/scissors';
  import Screwdriver from '@lucide/svelte/icons/screwdriver';
  import Search from '@lucide/svelte/icons/search';
  import Settings from '@lucide/svelte/icons/settings';
  import ShieldOff from '@lucide/svelte/icons/shield-off';
  import Shirt from '@lucide/svelte/icons/shirt';
  import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
  import ShoppingBasket from '@lucide/svelte/icons/shopping-basket';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import Smartphone from '@lucide/svelte/icons/smartphone';
  import Snowflake from '@lucide/svelte/icons/snowflake';
  import Sofa from '@lucide/svelte/icons/sofa';
  import Speaker from '@lucide/svelte/icons/speaker';
  import Sprout from '@lucide/svelte/icons/sprout';
  import Tag from '@lucide/svelte/icons/tag';
  import Tent from '@lucide/svelte/icons/tent';
  import Toolbox from '@lucide/svelte/icons/toolbox';
  import ToyBrick from '@lucide/svelte/icons/toy-brick';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Tv from '@lucide/svelte/icons/tv';
  import Umbrella from '@lucide/svelte/icons/umbrella';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import Upload from '@lucide/svelte/icons/upload';
  import Usb from '@lucide/svelte/icons/usb';
  import Utensils from '@lucide/svelte/icons/utensils';
  import Wallet from '@lucide/svelte/icons/wallet';
  import Warehouse from '@lucide/svelte/icons/warehouse';
  import WashingMachine from '@lucide/svelte/icons/washing-machine';
  import Watch from '@lucide/svelte/icons/watch';
  import Wine from '@lucide/svelte/icons/wine';
  import Wrench from '@lucide/svelte/icons/wrench';
  import X from '@lucide/svelte/icons/x';
  import type { ContainerIconKey } from '../../shared/icons';

  const ICONS = {
    archive: Archive,
    armchair: Armchair,
    'arrow-right-left': ArrowRightLeft,
    'arrow-up': ArrowUp,
    'arrow-up-right': ArrowUpRight,
    baby: Baby,
    backpack: Backpack,
    bath: Bath,
    'battery-charging': BatteryCharging,
    bed: Bed,
    'book-open': BookOpen,
    box: Box,
    briefcase: Briefcase,
    broom: Broom,
    cable: Cable,
    camera: Camera,
    car: Car,
    check: Check,
    'chevron-down': ChevronDown,
    'chevron-right': ChevronRight,
    'circle-alert': CircleAlert,
    clock: Clock,
    'cloud-off': CloudOff,
    coffee: Coffee,
    'cooking-pot': CookingPot,
    cpu: Cpu,
    'door-open': DoorOpen,
    download: Download,
    drill: Drill,
    dumbbell: Dumbbell,
    eye: Eye,
    fan: Fan,
    'file-text': FileText,
    flashlight: Flashlight,
    folder: Folder,
    'folder-plus': FolderPlus,
    footprints: Footprints,
    'gamepad-2': Gamepad2,
    gift: Gift,
    glasses: Glasses,
    guitar: Guitar,
    hammer: Hammer,
    'hard-drive': HardDrive,
    headphones: Headphones,
    'heart-pulse': HeartPulse,
    home: Home,
    image: Image,
    inbox: Inbox,
    'key-round': KeyRound,
    lamp: Lamp,
    laptop: Laptop,
    layers: Layers,
    'layout-template': LayoutTemplate,
    lightbulb: Lightbulb,
    lock: Lock,
    'log-out': LogOut,
    luggage: Luggage,
    'map-pin': MapPin,
    'maximize-2': Maximize2,
    minus: Minus,
    monitor: Monitor,
    notebook: Notebook,
    package: Package,
    'paint-roller': PaintRoller,
    palette: Palette,
    'paw-print': PawPrint,
    pencil: Pencil,
    pill: Pill,
    plug: Plug,
    plus: Plus,
    printer: Printer,
    'redo-2': Redo2,
    'refresh-cw': RefreshCw,
    refrigerator: Refrigerator,
    router: Router,
    scissors: Scissors,
    screwdriver: Screwdriver,
    search: Search,
    settings: Settings,
    'shield-off': ShieldOff,
    shirt: Shirt,
    'shopping-bag': ShoppingBag,
    'shopping-basket': ShoppingBasket,
    'sliders-horizontal': SlidersHorizontal,
    smartphone: Smartphone,
    snowflake: Snowflake,
    sofa: Sofa,
    speaker: Speaker,
    sprout: Sprout,
    tag: Tag,
    tent: Tent,
    toolbox: Toolbox,
    'toy-brick': ToyBrick,
    'trash-2': Trash2,
    tv: Tv,
    umbrella: Umbrella,
    'undo-2': Undo2,
    upload: Upload,
    usb: Usb,
    utensils: Utensils,
    wallet: Wallet,
    warehouse: Warehouse,
    'washing-machine': WashingMachine,
    watch: Watch,
    wine: Wine,
    wrench: Wrench,
    x: X,
  } as const;

  // Compile-time guard: every selectable ContainerIconKey must exist in ICONS
  type _AssertAllContainerIconsRegistered = Record<
    ContainerIconKey,
    (typeof ICONS)[keyof typeof ICONS]
  >;
  const _iconRegistryCheck: _AssertAllContainerIconsRegistered = ICONS;
  void _iconRegistryCheck;

  export type IconName = keyof typeof ICONS;
</script>

<script lang="ts">
  let {
    name,
    size = 16,
    strokeWidth = 1.75,
    class: className = '',
  }: {
    name: IconName;
    size?: number;
    strokeWidth?: number;
    class?: string;
  } = $props();

  const Component = $derived(ICONS[name] ?? Box);
</script>

<Component {size} {strokeWidth} class={className} aria-hidden="true" />
