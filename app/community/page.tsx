
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Eye,
  Heart,
  Leaf,
  Lightbulb,
  MessageCircle,
  MessagesSquare,
  PenLine,
  Search,
  Turtle,
  TrendingUp,
} from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { CommunityNotices } from "@/components/community-notices";
import {useSafety} from "@/components/member-safety";
import PostAuthor from "@/components/post-author";
import { usePostImageUrls } from "@/lib/post-image-urls";

type Category = "free" | "tips" | "question";
type CategoryFilter = "all" | Category;
type SortOrder = "newest" | "oldest" | "popular" | "views";

type Post = {
  id: string;
  category: Category;
  title: string;
  content: string;
  author_id: string | null;
  image_paths: string[];
  view_count: number;
  created_at: string;
  updated_at: string;
  like_count: number;
  comment_count: number;
  total_count: number;
};

type BrowsePostRow = {
  id: string;
  category: string;
  title: string;
  content: string;
  author_id: string | null;
  image_paths: string[] | null;
  view_count: number | null;
  created_at: string;
  updated_at: string;
  like_count: number | null;
  comment_count: number | null;
  total_count: number | null;
};

type AuthorRow = {
  post_id: string;
  nickname: string;
};

const PAGE_SIZE = 10;

const categories = [
  {
    id: "free" as const,
    name: "ììœ ê²Œì‹œíŒ",
    shortName: "ììœ ",
    description: "ê±°ë¶ì´ ì¼ìƒê³¼ ììœ ë¡œìš´ ì´ì•¼ê¸°",
    icon: MessagesSquare,
    color: "#64866a",
    background: "#edf5e8",
  },
  {
    id: "tips" as const,
    name: "ì •ë³´ ë° TIP ê³µìœ í•˜ê¸°",
    shortName: "ì •ë³´Â·TIP",
    description: "ì‚¬ìœ¡ ë…¸í•˜ìš°ì™€ ìœ ìš©í•œ ì •ë³´",
    icon: Lightbulb,
    color: "#a18455",
    background: "#f8f0df",
  },
  {
    id: "question" as const,
    name: "ì§ˆë¬¸",
    shortName: "ì§ˆë¬¸",
    description: "ê¶ê¸ˆí•œ ì ì„ í•¨ê»˜ í•´ê²°í•´ìš”",
    icon: CircleHelp,
    color: "#6c8ca9",
    background: "#eaf1f8",
  },
];

function getCategory(value: string) {
  return categories.find((item) => item.id === value);
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function formatNumber(value: number) {
  return value.toLocaleString("ko-KR");
}

function normalizeCategory(value: string): Category {
  if (
    value === "free" ||
    value === "tips" ||
    value === "question"
  ) {
    return value;
  }

  return "free";
}

function normalizePost(item: BrowsePostRow): Post {
  return {
    id: item.id,
    category: normalizeCategory(item.category),
    title: item.title,
    content: item.content,
    author_id: item.author_id,
    image_paths: item.image_paths ?? [],
    view_count: Number(item.view_count ?? 0),
    created_at: item.created_at,
    updated_at: item.updated_at,
    like_count: Number(item.like_count ?? 0),
    comment_count: Number(item.comment_count ?? 0),
    total_count: Number(item.total_count ?? 0),
  };
}

export default function CommunityPage() {
 const {blocked}=useSafety();
  const supabase = useMemo(() => getSupabase(), []);

  const [posts, setPosts] = useState<Post[]>([]);
  const imageUrls = usePostImageUrls(
    supabase,
    posts.flatMap((post) => post.image_paths),
  );

  const [authors, setAuthors] = useState<
    Record<string, string>
  >({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [category, setCategory] =
    useState<CategoryFilter>("all");

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortOrder>("newest");
  const [recentOnly, setRecentOnly] = useState(false);
  const [photosOnly, setPhotosOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const totalPages = Math.max(
    1,
    Math.ceil(totalCount / PAGE_SIZE)
  );

  useEffect(() => {
    setPage(1);
  }, [blocked]);

  useEffect(() => {
    if (!supabase) {
      setError("Supabase ì—°ê²° ì„¤ì •ì„ í™•ì¸í•´ ì£¼ì„¸ìš”.");
      setLoading(false);
      return;
    }

    let active = true;

    setLoading(true);
    setError("");

    const timer = window.setTimeout(async () => {
      try {
        const { data, error: fetchError } =
          await supabase.rpc("browse_tortoise_posts", {
            p_category: category,
            p_query: query.trim(),
            p_sort: sort,
            p_page: page,
            p_page_size: PAGE_SIZE,
            p_recent_only: recentOnly,
            p_photos_only: photosOnly,
          });

        if (!active) return;

        if (fetchError) {
          console.error(
            "ì»¤ë®¤ë‹ˆí‹° ëª©ë¡ ì¡°íšŒ ì‹¤íŒ¨:",
            fetchError.message
          );

          setError(
            "ê²Œì‹œê¸€ì„ ë¶ˆëŸ¬ì˜¤ì§€ ëª»í–ˆìŠµë‹ˆë‹¤. Supabase SQL ì„¤ì •ì„ í™•ì¸í•´ ì£¼ì„¸ìš”."
          );

          setPosts([]);
          setAuthors({});
          setTotalCount(0);
          return;
        }

        const rows =
          (data ?? []) as BrowsePostRow[];

        const loadedPosts = rows.map(normalizePost);

        const authorMap: Record<string, string> = {};

        if (loadedPosts.length > 0) {
          const authorResult = await supabase.rpc(
            "get_tortoise_post_authors",
            {
              p_post_ids: loadedPosts.map(
                (post) => post.id
              ),
            }
          );

          if (!active) return;

          if (authorResult.error) {
            console.error(
              "ì‘ì„±ì ì¡°íšŒ ì‹¤íŒ¨:",
              authorResult.error.message
            );
          } else {
            for (const author of (
              authorResult.data ?? []
            ) as AuthorRow[]) {
              authorMap[author.post_id] =
                author.nickname;
            }
          }
        }

        setAuthors(authorMap);
        setPosts(loadedPosts);

        setTotalCount(
          loadedPosts.length > 0
            ? loadedPosts[0].total_count
            : 0
        );
      } catch (caught) {
        if (!active) return;

        console.error(
          "ì»¤ë®¤ë‹ˆí‹° ëª©ë¡ ì˜¤ë¥˜:",
          caught
        );

        setError(
          "ê²Œì‹œê¸€ì„ ë¶ˆëŸ¬ì˜¤ëŠ” ì¤‘ ì˜¤ë¥˜ê°€ ë°œìƒí–ˆìŠµë‹ˆë‹¤."
        );

        setPosts([]);
        setAuthors({});
        setTotalCount(0);
      } finally {
        if (active) setLoading(false);
      }
    }, query ? 300 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    supabase,
    category,
    query,
    sort,
    page,
    recentOnly,
    photosOnly,
    blocked,
  ]);

  function updateCategory(value: CategoryFilter) {
    setCategory(value);
    setPage(1);
  }

  function updateSort(value: SortOrder) {
    setSort(value);
    setPage(1);
  }

  function updateQuery(value: string) {
    setQuery(value);
    setPage(1);
  }

  function updateRecent(value: boolean) {
    setRecentOnly(value);
    setPage(1);
  }

  function updatePhotos(value: boolean) {
    setPhotosOnly(value);
    setPage(1);
  }

  function resetFilters() {
    setCategory("all");
    setQuery("");
    setSort("newest");
    setRecentOnly(false);
    setPhotosOnly(false);
    setPage(1);
  }

  function moveToPage(nextPage: number) {
    if (
      nextPage < 1 ||
      nextPage > totalPages ||
      nextPage === page
    ) {
      return;
    }

    setPage(nextPage);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  function getImageUrl(path: string) {
    return imageUrls[path] ?? "";
  }

  const startPage = Math.max(1, page - 2);

  const endPage = Math.min(
    totalPages,
    startPage + 4
  );

  const adjustedStartPage = Math.max(
    1,
    endPage - 4
  );

  const pageNumbers = Array.from(
    {
      length:
        endPage - adjustedStartPage + 1,
    },
    (_, index) => adjustedStartPage + index
  );

  const firstItem =
    totalCount === 0
      ? 0
      : (page - 1) * PAGE_SIZE + 1;

  const lastItem = Math.min(
    page * PAGE_SIZE,
    totalCount
  );

  const visiblePosts = posts.filter((post) => !post.author_id || !blocked.includes(post.author_id));
  const activeFilters =
    category !== "all" ||
    query.trim().length > 0 ||
    recentOnly ||
    photosOnly;

  return (
    <main className="container-site min-h-screen min-w-0 pb-28 pt-5 text-[#405a46] sm:pt-9 md:pb-24">
      <Link
        href="/"
        className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#62866a]"
      >
        <ArrowLeft size={17} />
        í™ˆìœ¼ë¡œ ëŒì•„ê°€ê¸°
      </Link>

      {/* ìƒë‹¨ ì†Œê°œ */}
      <section className="mt-4 rounded-[22px] bg-[#eaf2e4] px-5 py-8 sm:mt-7 sm:rounded-[28px] sm:px-7 sm:py-12 md:px-12 md:py-16">
        <div className="flex items-center gap-2 text-[#62866a]">
          <Turtle size={22} />

          <span className="text-[10px] font-bold tracking-[0.15em] sm:text-xs sm:tracking-[0.18em]">
            TORTOISE COMMUNITY
          </span>
        </div>

        <h1 className="font-hand mt-4 text-3xl leading-tight sm:mt-5 sm:text-4xl md:text-6xl">
          ìš°ë¦¬ë“¤ì˜ ì´ì•¼ê¸°
        </h1>

        <p className="mt-4 text-sm leading-7 text-[#687c6b] sm:mt-5 sm:leading-8 md:text-base">
          ê±°ë¶ì´ì™€ í•¨ê»˜í•˜ëŠ” ì†Œì†Œí•œ ì¼ìƒë¶€í„°
          <br />
          ì‚¬ìœ¡ ë…¸í•˜ìš°ì™€ ê¶ê¸ˆí•œ ì´ì•¼ê¸°ê¹Œì§€.
          <br className="hidden sm:block" />

          <span className="sm:ml-1">
            ì„œë¡œì˜ ê²½í—˜ì„ ë‚˜ëˆ„ë©° í•¨ê»˜ ì„±ì¥í•´ìš”.
          </span>
        </p>

        <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-2 text-[11px] font-bold text-[#62866a] sm:mt-7 sm:px-4 sm:text-xs">
          <MessageCircle size={15} />
          ëˆ„êµ¬ë‚˜ ê²Œì‹œê¸€ì„ ì½ì„ ìˆ˜ ìˆì–´ìš”
        </div>
      </section>

      {/* ì¹´í…Œê³ ë¦¬ */}
      <section
        aria-label="ê²Œì‹œíŒ ì¹´í…Œê³ ë¦¬"
        className="mt-6 grid grid-cols-3 gap-2 sm:mt-10 sm:gap-4"
      >
        {categories.map((item) => {
          const Icon = item.icon;
          const selected = category === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                updateCategory(
                  selected ? "all" : item.id
                )
              }
              aria-pressed={selected}
              className={`min-w-0 rounded-2xl border p-3 text-center transition sm:rounded-[22px] sm:p-6 sm:text-left sm:hover:-translate-y-1 sm:hover:shadow-md ${
                selected
                  ? "border-[#83a78a] ring-2 ring-[#83a78a]/30"
                  : "border-white/80"
              }`}
              style={{
                backgroundColor: item.background,
              }}
            >
              <div
                className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-white/75 sm:mx-0 sm:h-12 sm:w-12 sm:rounded-2xl"
                style={{
                  color: item.color,
                }}
              >
                <Icon
                  size={23}
                  strokeWidth={1.8}
                />
              </div>

              <÷Íı¶‰Ëkºwµç@€€€€€€±…ÍÍ9…µ”ô‰½‰©•Ğµ½Ù•Èˆ4(€€€€€€€€€€€€€€€€€€€€¼ø4(4(€€€€€€€€€€€€€€€€€€€€ñ‰ÕÑÑ½¸4(€€€€€€€€€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ4(€€€€€€€€€€€€€€€€€€€€€‘¥Í…‰±•õíÍ…Ù¥¹ô4(€€€€€€€€€€€€€€€€€€€€€½¹±¥¬õì ¤€ôøÉ•µ½Ù•%µ…”¡¥µ…”¹¥¥ô4(€€€€€€€€€€€€€€€€€€€€€…É¥„µ±…‰•°õí€‘í¥µ…”¹™¥±”¹¹…µ•ôƒ²‚sªÆÁô4(€€€€€€€€€€€€€€€€€€€€€±…ÍÍ9…µ”ô‰…‰Í½±ÕÑ”É¥¡Ğ´ÈÑ½À´È™±•à ´ÄÀÜ´ÄÀ¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µ™Õ±°‰œµİ¡¥Ñ”¼äÔÀ´ÈÑ•áĞµÉ•´ÔÀÀÍ¡…‘½ÜµÍ´‘¥Í…‰±•é½Á…¥Ñä´ÔÀˆ4(€€€€€€€€€€€€€€€€€€€€ø4(€€€€€€€€€€€€€€€€€€€€€€ñQÉ…Í ÈÍ¥é”õìÄÙô€¼ø4(€€€€€€€€€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø4(€€€€€€€€€€€€€€€€€€ğ½‘¥Øø4(€€€€€€€€€€€€€€€€¤¥ô4(€€€€€€€€€€€€€€ğ½‘¥Øø4(€€€€€€€€€€€€¥ô4(€€€€€€€€€€ğ½‘¥Øø4(4(€€€€€€€€€í•ÉÉ½È€˜˜€ 4(€€€€€€€€€€€€ñÀ4(€€€€€€€€€€€€€É½±”ô‰…±•ÉĞˆ4(€€€€€€€€€€€€€±…ÍÍ9…µ”ô‰É½Õ¹‘•µá°‰œµÉ•´ÔÀÁà´ĞÁä´ÌÑ•áĞµÍ´Ñ•áĞµÉ•´ÜÀÀˆ4(€€€€€€€€€€€€ø4(€€€€€€€€€€€€€í•ÉÉ½Éô4(€€€€€€€€€€€€ğ½Àø4(€€€€€€€€€€¥ô4(4(€€€€€€€€€íÍÑ…ÑÕÌ€˜˜€ 4(€€€€€€€€€€€€ñÀ4(€€€€€€€€€€€€€É½±”ô‰ÍÑ…ÑÕÌˆ4(€€€€€€€€€€€€€±…ÍÍ9…µ”ô‰É½Õ¹‘•µá°‰œµl•‘˜Ñ”åtÁà´ĞÁä´ÌÑ•áĞµÍ´Ñ•áĞµlŒØÈàØÙ…tˆ4(€€€€€€€€€€€€ø4(€€€€€€€€€€€€€íÍÑ…ÑÕÍô4(€€€€€€€€€€€€ğ½Àø4(€€€€€€€€€€¥ô4(4(€€€€€€€€€€ñ‘¥Ø±…ÍÍ9…µ”ô‰™±•à™±•àµ½°µÉ•Ù•ÉÍ”…À´ÌÍ´é™±•àµÉ½ÜÍ´é™±•àµİÉ…ÀÍ´é©ÕÍÑ¥™äµ•¹ˆø4(€€€€€€€€€€€€ñ1¥¹¬4(€€€€€€€€€€€€€¡É•˜ôˆ½½µµÕ¹¥Ñäˆ4(€€€€€€€€€€€€€±…ÍÍ9…µ”ô‰¥¹±¥¹”µ™±•àµ¥¸µ ´ÄÈ¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µ™Õ±°‰½É‘•È‰½É‘•Èµl‘”İátÁà´ØÁä´ÌÑ•áĞµÍ´™½¹Ğµ‰½±Ñ•áĞµlŒÜÄàÔÜÍtˆ4(€€€€€€€€€€€€ø4(€€€€€€€€€€€€€ƒ²Ş£²04(€€€€€€€€€€€€ğ½1¥¹¬ø4(4(€€€€€€€€€€€€ñ‰ÕÑÑ½¸4(€€€€€€€€€€€€€ÑåÁ”ô‰ÍÕ‰µ¥Ğˆ4(€€€€€€€€€€€€€‘¥Í…‰±•õíÍ…Ù¥¹ô4(€€€€€€€€€€€€€±…ÍÍ9…µ”ô‰¥¹±¥¹”µ™±•àµ¥¸µ ´ÄÈ¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•È…À´ÈÉ½Õ¹‘•µ™Õ±°‰œµlŒØØáˆÙtÁà´ÜÁä´ÌÑ•áĞµÍ´™½¹Ğµ‰½±Ñ•áĞµİ¡¥Ñ”ÑÉ…¹Í¥Ñ¥½¸¡½Ù•Èé‰œµlŒÔÈÜÔÔát‘¥Í…‰±•é½Á…¥Ñä´ÔÀˆ4(€€€€€€€€€€€€ø4(€€€€€€€€€€€€€€ñA•¹1¥¹”Í¥é”õìÄİô€¼ø4(€€€€€€€€€€€€€íÍ…Ù¥¹œ€ü€‹®NÇ®†tƒ²’D¸¸¸ˆ€è€‹ªÊ3².sªâ ƒ®NÇ®†t‰ô4(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø4(€€€€€€€€€€ğ½‘¥Øø4(€€€€€€€€ğ½™½É´ø4(€€€€€€¥ô4(€€€€ğ½µ…¥¸ø4(€€¤ì4)ô4(