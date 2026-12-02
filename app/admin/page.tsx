
"use client";

import {ReportQueue} from "@/components/member-safety";
import {
  useCallback,
  useEffect,
  useState,
} from "react";

import Link from "next/link";

import {
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  Users,
  UserPlus,
  FileText,
  MessageCircle,
  CornerDownRight,
  Heart,
  Turtle,
  NotebookPen,
  Pin,
  ChartNoAxesColumn,
  ExternalLink,
  CalendarDays,
} from "lucide-react";

import { getSupabase } from "@/lib/supabase";
import { ADMIN_UID } from "@/lib/admin-identity";

type Member = {
  nickname: string;
  created_at: string;
  last_sign_in_at: string | null;
};

type Post = {
  id: string;
  title: string;
  category: string;
  view_count: number;
  created_at: string;
};

type Comment = {
  id: string;
  post_id: string;
  parent_id: string | null;
  nickname: string;
  content: string;
  post_title: string;
  created_at: string;
};

type Notice = {
  id: string;
  title: string;
  pinned_at: string;
};

type Activity = {
  date: string;
  members: number;
  posts: number;
  comments: number;
};

type WithdrawalRequest = {
  owner_id: string;
  requested_at: string;
  processing_state: "requested" | "processing_started" | "privacy_prepared";
  retryable: boolean;
};

type Dashboard = {
  members: number;
  members_today: number;
  members_week: number;
  posts: number;
  comments: number;
  replies: number;
  likes: number;
  turtles: number;
  growth_records: number;
  notices: number;

  recent_members: Member[];
  recent_posts: Post[];
  recent_comments: Comment[];
  pinned_posts: Notice[];
  daily_activity: Activity[];
};

type Tab =
  | "overview"
  | "members"
  | "posts"
  | "comments"
  | "notices";

const tabs: {
  id: Tab;
  label: string;
}[] = [
  { id: "overview", label: "ì „ì²´ í˜„í™©" },
  { id: "members", label: "íšŒì›" },
  { id: "posts", label: "ê²Œì‹œê¸€" },
  { id: "comments", label: "ëŒ“ê¸€" },
  { id: "notices", label: "ê³µì§€ì‚¬í•­" },
];

const categoryNames: Record<string, string> = {
  free: "ììœ ê²Œì‹œíŒ",
  tips: "ì •ë³´Â·TIP",
  question: "ì§ˆë¬¸",
};

function formatNumber(value: number) {
  return Number(value ?? 0).toLocaleString("ko-KR");
}

function formatDate(value: string | null) {
  if (!value) return "ê¸°ë¡ ì—†ìŒ";

  return new Date(value).toLocaleString(
    "ko-KR",
    {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }
  );
}

const panel =
  "rounded-[22px] border border-[#e3e9df] bg-white p-4 sm:p-6";

export default function AdminPage() {
  const [data, setData] =
    useState<Dashboard | null>(null);

  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [updatedAt, setUpdatedAt] = useState("");
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [withdrawalQueueError, setWithdrawalQueueError] = useState("");

  const loadDashboard = useCallback(async () => {
    const db = getSupabase();

    setLoading(true);
    setData(null);
    setError("");
    setDenied(false);

    try {
      if (!db) {
        throw new Error("Supabase ì—°ê²°ì„ í™•ì¸í•´ ì£¼ì„¸ìš”.");
      }

      const {
        data: auth,
        error: authError,
      } = await db.auth.getUser();

      if (
        authError ||
        auth.user?.id !== ADMIN_UID
      ) {
        setDenied(true);
        return;
      }

      const result = await db.rpc(
        "get_tortoise_admin_dashboard"
      );

      if (result.error) {
        if (result.error.code === "42501") {
          setDenied(true);
          return;
        }

        throw result.error;
      }

      const {
        data: verified,
      } = await db.auth.getUser();

      if (verified.user?.id !== ADMIN_UID) {
        setDenied(true);
        return;
      }

      setData(result.data as Dashboard);

      const queueResult = await db.rpc("get_tortoise_withdrawal_queue");
      if (queueResult.error) {
        setWithdrawalQueueError("íƒˆí‡´ ìš”ì²­ ëª©ë¡ì„ ë¶ˆëŸ¬ì˜¤ì§€ ëª»í–ˆìŠµë‹ˆë‹¤.");
        setWithdrawals([]);
      } else {
        setWithdrawalQueueError("");
        setWithdrawals((queueResult.data ?? []) as WithdrawalRequest[]);
      }

      setUpdatedAt(
        new Date().toISOString()
      );

    } catch (caught) {
      console.error("ê´€ë¦¬ì í†µê³„ ì¡°íšŒ ì‹¤íŒ¨", caught);

      setError(
        "ê´€ë¦¬ì ì •ë³´ë¥¼ ë¶ˆëŸ¬ì˜¤ì§€ ëª»í–ˆìŠµë‹ˆë‹¤. SQL ì„¤ì •ì„ í™•ì¸í•´ ì£¼ì„¸ìš”."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const db = getSupabase();

    void loadDashboard();

    if (!db) return;

    const {
      data: { subscription },
    } = db.auth.onAuthStateChange(
      (_event, session) => {
        if (session?.user.id !== ADMIN_UID) {
          setData(null);
          setDenied(true);
        }
      }
    );

    return () => subscription.unsubscribe();
  }, [loadDashboard]);

  if (denied) {
    return (
      <main className="container-site min-h-[65vh] px-4 py-16 text-center text-[#405a46]">
        <ShieldAlert
          size={48}
          className="mx-auto text-[#b58a78]"
        />

        <h1 className="font-hand mt-5 text-3xl">
          ì ‘ê·¼ ê¶Œí•œì´ ì—†ìŠµë‹ˆë‹¤
        </h1>

        <p className="mt-4 text-sm text-[#829482]">
          ê´€ë¦¬ì ê³„ì •ìœ¼ë¡œë§Œ ì´ìš©í•  ìˆ˜ ìˆìŠµë‹ˆë‹¤.
        </p>

        <Link
          href="/"
          className="mt-7 inline-flex rounded-full bg-[#668b6c] px-6 py-3 text-sm font-bold text-white"
        >
          í™ˆìœ¼ë¡œ ëŒì•„ê°€ê¸°
        </Link>
      </main>
    );
  }

  const cards = data
    ? [
        {
          label: "ì „ì²´ íšŒì›",
          value: data.members,
          icon: Users,
        },
        {
          label: "ì˜¤ëŠ˜ ê°€ì…",
          value: data.members_today,
          icon: UserPlus,
        },
        {
          label: "ìµœê·¼ 7ì¼ ê°€ì…",
          value: data.members_week,
          icon: CalendarDays,
        },
        {
          label: "ì „ì²´ ê²Œì‹œê¸€",
          value: data.posts,
          icon: FileText,
        },
        {
          label: "ì „ì²´ ëŒ“ê¸€Â·ë‹µê¸€",
          value: data.comments,
          icon: MessageCircle,
        },
        {
          label: "ëŒ€ëŒ“ê¸€",
          value: data.replies,
          icon: CornerDownRight,
        },
        {
          label: "ì „ì²´ ì¢‹ì•„ìš”",
          value: data.likes,
          icon: Heart,
        },
        {
          label: "ë“±ë¡ ê±°ë¶ì´",
          value: data.turtles,
          icon: Turtle,
        },
        {
          label: "ì„±ì¥ ê¸°ë¡",
          value: data.growth_records,
          icon: NotebookPen,
        },
        {
          label: "ê³ ì • ê³µì§€ê¸€",
          value: data.notices,
          icon: Pin,
        },
      ]
    : [];

  const maxActivity = Math.max(
    1,
    ...(data?.daily_activity ?? []).flatMap(
      (item) => [
        item.members,
        item.posts,
        item.comments,
      ]
    )
  );

  function renderMembers() {
    if (!data) return null;

    return (
      <section className={panel}>
        <h2 className="flex items-center gap-2 font-bold">
          <Users size={19} />
          ìµœê·¼ ê°€ì… íšŒì›
        </h2>

        <p className="mt-2 text-xs text-[#829482]">
          ìµœê·¼ ê°€ì…ì ìµœëŒ€ 50ëª…ì„ í‘œì‹œí•©ë‹ˆë‹¤.
        </p>

        <div className="mt-4 divide-y divide-[#edf0e9]">
          {data.recent_members.length === 0 && (
            <p className="py-7 text-center text-sm text-[#829482]">
              ë“±ë¡ëœ íšŒì›ì´ ì—†ìŠµë‹ˆë‹¤.
            </p>
          )}

          {data.recent_members.map(
            (member, index) => (
              <div
                key={`${member.created_at}-${index}`}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div className="min-w-0">
                  <p className="break-all text-sm font-bold">
                    {member.nickname}
                  </p>

                  <p className="mt-1 text-[11px] text-[#829482]">
                    ê°€ì…: {formatDate(member.created_at)}
                  </p>
                </div>

                <div className="text-right text-[11px] text-[#829482]">
                  <p>ìµœê·¼ ë¡œê·¸ì¸</p>
                  <p className="mt-1">
                    {formatDate(member.last_sign_in_at)}
                  </p>
                </div>
              </div>
            )
          )}
        </div>
      </section>
    );
  }

  function renderPosts() {
    if (!data) return null;

    return (
      <section className={panel}>
        <h2 className="flex items-center gap-2 font-bold">
          <FileText size={19} />
          ìµœê·¼ ê²Œì‹œê¸€
        </h2>

        <p className="mt-2 text-xs text-[#829482]">
          ê²Œì‹œê¸€ì„ ì„ íƒí•˜ë©´ ê¸°ì¡´ ê´€ë¦¬ì ê¸°ëŠ¥ì„ ì´ìš©í•  ìˆ˜ ìˆìŠµë‹ˆë‹¤.
        </p>

        <div className="mt-4 divide-y divide-[#edf0e9]">
          {data.recent_posts.length === 0 && (
            <p className="py-7 text-center text-sm text-[#829482]">
              ì‘ì„±ëœ ê²Œì‹œê¸€ì´ ì—†ìŠµë‹ˆë‹¤.
            </p>
          )}

          {data.recent_posts.map((post) => (
            <Link
              key={post.id}
              href={`/community/${post.id}`}
              cl×=ŞÚ$z{-®éÜj×Û\ÜÓ˜[YOH›Øš™XİXÛİ™\ˆƒBˆÏƒBƒBˆÜ[ˆÛ\ÜÓ˜[YOH˜XœÛÛ]H›İÛKLˆYLˆ›İ[™YY[™ËVÈÍ˜×HLˆKLH^VÌLH›ÛX›Û^]Ú]HƒBˆ; â; «;)áBˆÜÜ[ƒBƒBˆ]ÛƒBˆ\OH˜]ÛˆƒBˆ\ØX›Y^ÜØ]š[™ßCBˆÛÛXÚÏ^Ê
HOƒBˆ™[[İ™S™]Ò[XYÙJ][KšY
CBˆCBˆ\šXK[X™[H» â; «;)á;(';&nƒBˆÛ\ÜÓ˜[YOH˜XœÛÛ]HšYÚLˆÜLˆ›^LLËLL][\ËXÙ[\ˆ\İYKXÙ[\ˆ›İ[™YY[™Ë]Ú]KÎMH^\™YMLÚYİË\ÛH\ØX›Y›ÜXÚ]KMLƒBˆƒBˆ˜\ÚˆÚ^™O^ÌMŸHÏƒBˆØ]ÛƒBˆÙ]ƒBˆ
J_CBˆÙ]ƒBˆ
_CBƒBˆ[œ]Bˆ™Y^Ùš[R[œ]™YŸCBˆ\OH™š[HƒBˆXØÙ\Hš[XYÙKÚœYË[XYÙKÜ™Ë[XYÙKİÙXœƒBˆ][\CBˆ\ØX›Y^ÜØ]š[™ßCBˆÛÚ[™ÙO^Ú[™R[XYÙTÙ[XİCBˆÛ\ÜÓ˜[YOHšY[ˆƒBˆ\šXK[X™[H»-¥:¬ ;eh; «;)á;!(;`çHƒBˆÏƒBƒBˆ]ÛƒBˆ\OH˜]ÛˆƒBˆ\ØX›Y^ÃBˆØ]š[™ÈBˆÙ\[XYÙ\Ë›[™İ
ÃBˆ™]Ò[XYÙ\Ë›[™İCBˆPVÒSPQÑTÃBˆCBˆÛÛXÚÏ^Ê
HOƒBˆš[R[œ]™Y‹˜İ\œ™[Ë˜ÛXÚÊ
CBˆCBˆÛ\ÜÓ˜[YOH™›^Z[‹ZLÌˆËY[›^XÛÛ][\ËXÙ[\ˆ\İYKXÙ[\ˆ›İ[™YL›Ü™\‹Lˆ›Ü™\‹Y\ÚY›Ü™\‹VÈØÙ˜ØWH™Ë]Ú]HMKMˆ^VÈÍÌNLÌ×Hİ™\˜™ËVÈÙŒÙYH\ØX›Y›ÜXÚ]KMLÛNœMHÛNœKNƒBˆƒBˆ[XYÙT\ÈÚ^™O^ÌHÏƒBƒBˆÜ[ˆÛ\ÜÓ˜[YOH›]LÈ^\ÛH›ÛX›ÛƒBˆ; «;)á;-¥:¬ ;ef:®,BˆÜÜ[ƒBƒBˆÜ[ˆÛ\ÜÓ˜[YOH›]Lˆ^^ÈƒBˆ”Ë‘ËÑP”0­ÃBˆ{'©zâîH;-g:ã SPƒBˆÜÜ[ƒBˆØ]ÛƒBˆÙ]ƒBƒBˆØXİ[Û‘\œ›Üˆ	‰ˆ
BˆBˆ›ÛOH˜[\ƒBˆÛ\ÜÓ˜[YOHœ›İ[™Y^™Ë\™YMLM^\ÛH^\™YMŒƒBˆƒBˆØXİ[Û‘\œ›ÜŸCBˆÜƒBˆ
_CBƒBˆÜİ]\È	‰ˆ
BˆBˆ›ÛOHœİ]\ÈƒBˆÛ\ÜÓ˜[YOHœ›İ[™Y^™ËVÈÙYNWHM^\ÛH^VÈÍŒ˜WHƒBˆƒBˆÜİ]\ßCBˆÜƒBˆ
_CBƒBˆ]ˆÛ\ÜÓ˜[YOH™›^›^XÛÛ\™]™\œÙHØ\LÈÛN™›^\›İÈÛNš\İYKY[™ƒBˆ]ÛƒBˆ\OH˜]ÛˆƒBˆ\ØX›Y^ÜØ]š[™ßCBˆÛÛXÚÏ^ØØ[˜Ù[ÜİY]CBˆÛ\ÜÓ˜[YOH›Z[‹ZLLˆËY[›İ[™YY[›Ü™\ˆ›Ü™\‹VÈÙÙMÙH™Ë]Ú]HMˆKLÈ^\ÛH\ØX›Y›ÜXÚ]KMLÛNËX]]ÈƒBˆƒBˆ;-ê;!£BˆØ]ÛƒBƒBˆ]ÛƒBˆ\OHœİX›Z]ƒBˆ\ØX›Y^ÜØ]š[™ßCBˆÛ\ÜÓ˜[YOH›Z[‹ZLLˆËY[›İ[™YY[™ËVÈÍ˜×HMˆKLÈ^\ÛH›ÛX›Û^]Ú]H\ØX›Y›ÜXÚ]KMLÛNËX]]ÈƒBˆƒBˆÜØ]š[™ÃBˆÈ»( ;'©H;)$K‹‹ˆƒBˆˆ»"&;(%H;&a:èãŸCBˆØ]ÛƒBˆÙ]ƒBˆÙ›Ü›OƒBˆ
Hˆ
BˆƒBˆÜ[ˆÛ\ÜÓ˜[YOHš[›[™KY›^›İ[™YY[™ËVÈÙMY™—HMKLˆ^^È›ÛX›Û^VÈÍŒ˜WHƒBˆØØ]YÛÜS˜[Y\ÖÜÜİ˜Ø]YÛÜW_CBˆÜÜ[ƒBƒBˆHÛ\ÜÓ˜[YOH™›ÛZ[™]Mœ™XZË]ÛÜ™È^VÌÜHXY[™Ë\ÛYÈÛN›]MˆÛN^LŞY^MƒBˆÜÜİ]_CBˆÚOƒBƒBˆËÊˆ;'¤{!,{'¤:ââzá);'¡
‹ßCBˆ]ˆÛ\ÜÓ˜[YOH›]MƒBˆÜİ]]ÜƒBˆÜİY^ÜÜİšYCBˆ]]Ü’Y^ÜÜİ˜]]Ü—ÚYCBˆÏƒBˆÙ]ƒBƒBˆØY™]PXİ[ÛœÈÚ[™HœÜİˆY^ÜÜİšYH]]Ü^ÜÜİ˜]]Ü—ÚYKÏƒBˆËÊˆ:¬í{)à:® :­ :é«
‹ßCBˆÜİ›İXÙPÛÛ›ÛBˆÙ^O^ÜÜİšYCBˆÜİY^ÜÜİšYCBˆ\ĞYZ[^Ú\ĞYZ[ŸCBˆ\ØX›Y^ÜØ]š[™ßCBˆÏƒBƒBˆ]ˆÛ\ÜÓ˜[YOH›]M›^›^]Ü˜\][\ËXÙ[\ˆ\İYKX™]ÙY[ˆØ\LÈÛN›]MHÛN™Ø\MƒBˆ]ˆÛ\ÜÓ˜[YOH™›^›^]Ü˜\][\ËXÙ[\ˆØ\^MØ\^KLˆ^VÌL\H^VÈÎM—HÛN^^ÈƒBˆÜ[ˆÛ\ÜÓ˜[YOHš[›[™KY›^][\ËXÙ[\ˆØ\LHƒBˆØ[[™\‘^\ÈÚ^™O^ÌM_HÏƒBƒBˆÙ›Ü›X]]JÜİ˜Ü™X]YØ]
_CBˆÜÜ[ƒBƒBˆÜ[ˆÛ\ÜÓ˜[YOHš[›[™KY›^][\ËXÙ[\ˆØ\LHƒBˆ^YHÚ^™O^ÌM_HÏƒBƒBˆ;(l;f£ÈˆŸCBƒBˆÜÜİšY]×ØÛİ[ÓØØ[Tİš[™ÊBˆšÛËRÔˆƒBˆ
_CBˆÜÜ[ƒBˆÙ]ƒBƒBˆÊ\ÔÜİİÛ™\ˆ\ĞYZ[ŠH	‰ˆ
Bˆ]ˆÛ\ÜÓ˜[YOH™›^][\ËXÙ[\ˆØ\LˆÛN™Ø\LÈƒBˆÚ\ÔÜİİÛ™\ˆ	‰ˆ
Bˆ]ÛƒBˆ\OH˜]ÛˆƒBˆ\ØX›Y^ÜØ]š[™ßCBˆÛÛXÚÏ^Üİ\ÜİY]CBˆÛ\ÜÓ˜[YOHš[›[™KY›^Z[‹ZLL][\ËXÙ[\ˆØ\LH›İ[™Y[ÈLˆ^^È›ÛX›Û^VÈÍ˜×HƒBˆƒBˆ[˜Ú[Ú^™O^ÌM_HÏƒBˆ;"&;(%CBˆØ]ÛƒBˆ
_CBƒBˆ]ÛƒBˆ\OH˜]ÛˆƒBˆ\ØX›Y^ÜØ]š[™ßCBˆÛÛXÚÏ^Ù[]TÜİCBˆÛ\ÜÓ˜[YOHš[›[™KY›^Z[‹ZLL][\ËXÙ[\ˆØ\LH›İ[™Y[ÈLˆ^^È›ÛX›Û^\™YMLƒBˆƒBˆ˜\ÚˆÚ^™O^ÌM_HÏƒBƒBˆÚ\ÔÜİİÛ™\ƒBˆÈ» «{('ƒBˆˆº­ :é«;'¤; «{('ŸCBˆØ]ÛƒBˆÙ]ƒBˆ
_CBˆÙ]ƒBƒBˆØXİ[Û‘\œ›Üˆ	‰ˆ
BˆBˆ›ÛOH˜[\ƒBˆÛ\ÜÓ˜[YOH›]M^\ÛH^\™YMŒƒBˆƒBˆØXİ[Û‘\œ›ÜŸCBˆÜƒBˆ
_CBˆÏƒBˆ
_CBˆÚXY\ƒBƒBˆÈJY][™ÔÜİ	‰ˆ\ÔÜİİÛ™\ŠH	‰ˆ
Bˆ]ˆÛ\ÜÓ˜[YOH›Z[‹]ËLMKMÈÛNœMˆÛNœKLLYœLLƒBˆ]ˆÛ\ÜÓ˜[YOH›Z[‹ZVÌLHÚ]\ÜXÙK\™K]Ü˜\œ™XZË]ÛÜ™È^VÌM\HXY[™ËMÈÛN›Z[‹ZVÌLŒHÛN^\ÛHÛN›XY[™ËNY^X˜\ÙHƒBˆÜÜİ˜ÛÛ[CBˆÙ]ƒBƒBˆËÊˆ;,ª:í ; «;)á
‹ßCBˆÜÜİš[XYÙWÜ]Ë›[™İˆ	‰ˆ
BˆÙXİ[ÛˆÛ\ÜÓ˜[YOH›]MÈ›Ü™\‹]›Ü™\‹VÈÙYŒNWHMˆÛN›]NHÛNœNƒBˆ]ˆÛ\ÜÓ˜[YOH›X‹MH›^][\ËXÙ[\ˆØ\Lˆ^VÈÍ˜×HƒBˆ[XYÙRXÛÛˆÚ^™O^ÌŒHÏƒBƒBˆˆÛ\ÜÓ˜[YOH^\ÛH›ÛX›ÛƒBˆ;,ª:í ; «;)áÈˆŸCBˆÜÜİš[XYÙWÜ]Ë›[™İ{'©CBˆÚƒBˆÙ]ƒBƒBˆ]ˆÛ\ÜÓ˜[YOH™ÜšYZ[‹]ËLØ\LÈÛN™ÜšYXÛÛËLˆÛN™Ø\MƒBˆÜÜİš[XYÙWÜ]Ë›X\
Bˆ
][™^
HOˆ
BˆÙ][XYÙU\›
]
HÈCBˆÙ^O^Ø	Ü]KIÚ[™^XCBˆ™Y^ÙÙ][XYÙU\›
]
_CBˆ\™Ù]H—Ø›[šÈƒBˆ™[H››ÛÜ[™\ˆ›Ü™Y™\œ™\ˆƒBˆÛ\ÜÓ˜[YOH˜›ØÚÈİ™\™›İËZY[ˆ›İ[™YL›Ü™\ˆ›Ü™\‹VÈÙLÙNY—H™ËVÈÙÙŒWHƒBˆ\šXK[X™[^Ø;,ª:í ; «;)á	Ú[™^
È_H;`k:¬£:ìí:®,CBˆƒBˆ]ˆÛ\ÜÓ˜[YOHœ™[]]™H\ÜXİVÍÌ×HËY[ƒBˆ[XYÙCBˆÜ˜Ï^ÙÙ][XYÙU\›
]
_CBˆ[^Ø:¬£;"ç:® ;,ª:í ; «;)á	Ú[™^
È_XCBˆš[Bˆ[›Ü[Z^™YBˆÚ^™\ÏHŠX^]ÚYˆ
HLËLÈƒBˆÛ\ÜÓ˜[YOH›Øš™XİXÛÛZ[ˆƒBˆÏƒBˆÙ]ƒBˆØOˆˆ[Bˆ
CBˆ
_CBˆÙ]ƒBˆÜÙXİ[ÛƒBˆ
_CBƒBˆËÊˆ;(¢û%a;&¥
‹ßCBˆ]ˆÛ\ÜÓ˜[YOH›]N›^›^XÛÛ][\ËXÙ[\ˆ›Ü™\‹]›Ü™\‹VÈÙYŒNWHMÈÛN›]LLÛNœNƒBˆ]ÛƒBˆ\OH˜]ÛˆƒBˆ\ØX›Y^ÛZÚ[™ÈØ]š[™ßCBˆÛÛXÚÏ^İÙÙÛSZÙ_CBˆ\šXK\™\ÜÙY^Ú\ÓZÙYCBˆÛ\ÜÓ˜[YO^Ø[›[™KY›^Z[‹ZLLˆ][\ËXÙ[\ˆ\İYKXÙ[\ˆØ\LÈ›İ[™YY[›Ü™\ˆMÈKLÈ^\ÛH›ÛX›Û˜[œÚ][Ûˆ\ØX›Y›ÜXÚ]KML	ÃBˆ\ÓZÙYBˆÈ˜›Ü™\‹VÈÙY˜ÍXÎH™ËVÈÙ™™ŒŒWH^VÈÙMÍWHƒBˆˆ˜›Ü™\‹VÈÙÙMÙH™Ë]Ú]H^VÈÍÌNMÌ×Hİ™\˜™ËVÈÙYYŒ—HƒBˆXCBˆƒBˆX\BˆÚ^™O^ÌŒCBˆš[^ÃBˆ\ÓZÙYBˆÈ˜İ\œ™[ÛÛÜˆƒBˆˆ››Û™HƒBˆCBˆÏƒBƒBˆÚ\ÓZÙYBˆÈ»(¢û%a;&¥;-ê;!£ƒBˆˆ»(¢û%a;&¥ŸCBƒBˆÜ[ƒBˆÛZÙPÛİ[ÓØØ[Tİš[™ÊBˆšÛËRÔˆƒBˆ
_CBˆÜÜ[ƒBˆØ]ÛƒBƒBˆÈ]\Ù\ˆ	‰ˆ
BˆÛ\ÜÓ˜[YOH›]LÈ^^È^VÈÎX˜XNNWHƒBˆ;(¢û%a;&¥:â¥:èg:­î;'n;fáBˆ:â!:éo;"&;'¢;"­zââ:âéƒBˆÜƒBˆ
_CBˆÙ]ƒBˆÙ]ƒBˆ
_CBˆØ\XÛOƒBƒBˆËÊˆ:ã$ú® :ì#È:ã :ã$ú® 
‹ßCBˆÛÛ[][š]PÛÛ[Y[ÃBˆÙ^O^ÜÜİšYCBˆÜİY^ÜÜİšYCBˆ\Ù\^İ\Ù\ŸCBˆÏƒBƒBˆ]ˆÛ\ÜÓ˜[YOH›]MÈ›^\İYKXÙ[\ˆÛN›]NƒBˆ[šÃBˆ™YH‹ØÛÛ[][š]HƒBˆÛ\ÜÓ˜[YOHš[›[™KY›^Z[‹ZLLˆ][\ËXÙ[\ˆ\İYKXÙ[\ˆØ\Lˆ›İ[™YY[™ËVÈÍ˜×HMÈKLÈ^\ÛH›ÛX›Û^]Ú]HƒBˆƒBˆ\œ›İÓYÚ^™O^ÌMßHÏƒBˆ:¬£;"ç:® :êªzègCBˆÓ[šÏƒBˆÙ]ƒBˆÏƒBˆ
_CBˆÛXZ[ƒBˆ
NÃBŸCB