
"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { getSupabase } from "@/lib/supabase";
import { ADMIN_UID } from "@/lib/admin-identity";

import {
  ArrowLeft,
  CalendarDays,
  Eye,
  Heart,
  ImageIcon,
  ImagePlus,
  Pencil,
  Trash2,
  Turtle,
} from "lucide-react";

import {SafetyActions,useSafety} from "@/components/member-safety";
import PostAuthor from "@/components/post-author";
import CommunityComments from "@/components/community-comments";
import { PostNoticeControl } from "@/components/community-notices";
import { usePostImageUrls } from "@/lib/post-image-urls";

type Category = "free" | "tips" | "question";

type Post = {
  id: string;
  author_id: string | null;
  category: Category;
  title: string;
  content: string;
  image_paths: string[];
  view_count: number;
  created_at: string;
  updated_at: string;
};

type NewImage = {
  id: string;
  file: File;
  preview: string;
};


const BUCKET = "tortoise-post-images";
const MAX_IMAGES = 5;
const MAX_SIZE = 5 * 1024 * 1024;
const VIEW_INTERVAL = 30 * 60 * 1000;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const categoryNames: Record<Category, string> = {
  free: "자유게시판",
  tips: "정보 및 TIP 공유하기",
  question: "질문",
};

const postFields =
  "id, author_id, category, title, content, image_paths, view_count, created_at, updated_at";

function formatDate(value: string) {
  return new Date(value).toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function CommunityPostPage() {
 const {blocked}=useSafety();
  const params = useParams();
  const router = useRouter();
  const postId = params.id as string;
  const supabase = getSupabase();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const newImagesRef = useRef<NewImage[]>([]);

  const [post, setPost] = useState<Post | null>(null);
  const imageUrls = usePostImageUrls(supabase, post?.image_paths ?? []);
  const [user, setUser] = useState<User | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [liking, setLiking] = useState(false);

  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");

  const [likeCount, setLikeCount] = useState(0);
  const [isLiked, setIsLiked] = useState(false);

  const [editingPost, setEditingPost] = useState(false);

  const [postCategory, setPostCategory] =
    useState<Category>("free");

  const [postTitle, setPostTitle] = useState("");
  const [postContent, setPostContent] = useState("");

  const [keptImages, setKeptImages] =
    useState<string[]>([]);

  const [newImages, setNewImages] =
    useState<NewImage[]>([]);

  useEffect(() => {
    newImagesRef.current = newImages;
  }, [newImages]);

  useEffect(() => {
    return () => {
      newImagesRef.current.forEach((item) => {
        URL.revokeObjectURL(item.preview);
      });
    };
  }, []);

  useEffect(() => {
    if (!supabase || !postId) {
      setError("Supabase 연결 설정을 확인해 주세요.");
      setLoading(false);
      return;
    }

    let active = true;

    async function loadData() {
      setLoading(true);
      setError("");
      setActionError("");
      setPost(null);
      setEditingPost(false);

      try {
        const [postResult, authResult] =
          await Promise.all([
            supabase!
              .from("tortoise_posts")
              .select(postFields)
              .eq("id", postId)
              .maybeSingle(),

            supabase!.auth.getUser(),
          ]);

        if (!active) return;

        setUser(authResult.data.user ?? null);

        if (postResult.error) {
          setError(
            "게시글을 불러오지 못했습니다. SQL 설정을 확인해 주세요."
          );

          return;
        }

        if (!postResult.data) {
          setError(
            "존재하지 않거나 삭제된 게시글입니다."
          );

          return;
        }

        const loaded = postResult.data as Post;

        setPost({
          ...loaded,
          image_paths: loaded.image_paths ?? [],
          view_count: loaded.view_count ?? 0,
        });

        setPostCategory(loaded.category);
        setPostTitle(loaded.title);
        setPostContent(loaded.content);
        setKeptImages(loaded.image_paths ?? []);

        // 30분 이내 중복 조회 감소
        const viewKey = `tortoise_view_${postId}`;
        const now = Date.now();

        let shouldCount = true;

        try {
          const lastView = Number(
            window.localStorage.getItem(viewKey) ?? 0
          );

          if (now - lastView < VIEW_INTERVAL) {
            shouldCount = false;
          }

          if (shouldCount) {
            window.localStorage.setItem(
              viewKey,
              String(now)
            );
          }
        } catch {
          // 브라우저 저장소 사용 불가 시에도 페이지 유지
        }

        if (shouldCount) {
          const {
            data: updatedViews,
            error: viewError,
          } = await supabase!.rpc(
            "increment_tortoise_post_view",
            {
              target_post_id: postId,
            }
          );

          if (!active) return;

          if (
            !viewError &&
            typeof updatedViews === "number"
          ) {
            setPost((previous) =>
              previous
                ? {
                    ...previous,
                    view_count: updatedViews,
                  }
                : previous
            );
          } else if (viewError) {
            console.error(
              "조회수 업데이트 실패:",
              viewError.message
            );

            try {
              window.localStorage.removeItem(viewKey);
            } catch {
              // 저장소 사용 불가
            }
          }
        }
      } catch (caught) {
        if (!active) return;

        console.error(caught);

        setError(
          "게시글을 불러오는 중 오류가 발생했습니다."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadData();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (active) {
          setUser(session?.user ?? null);
        }
      }
    );

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [postId, supabase]);

  const viewerId=user?.id;
  // 좋아요 조회
  useEffect(() => {
    if (!supabase || !postId) return;

    let active = true;

    async function loadLikes() {
      const countResult = await supabase!
        .from("tortoise_post_likes")
        .select("post_id", {
          count: "exact",
          head: true,
        })
        .eq("post_id", postId);

      if (!active) return;

      if (!countResult.error) {
        setLikeCount(countResult.count ?? 0);
      } else {
        console.error(
          "좋아요 수 조회 실패:",
          countResult.error.message
        );
      }

      if (viewerId) {
        const {
          data,
          error: likeError,
        } = await supabase!
          .from("tortoise_post_likes")
          .select("post_id")
          .eq("post_id", postId)
          .eq("user_id", viewerId)
          .maybeSingle();

        if (!active) return;

        if (!likeError) {
          setIsLiked(!!data);
        }
      } else {
        setIsLiked(false);
      }
    }

    void loadLikes();

    return () => {
      active = false;
    };
  }, [postId, supabase, viewerId]);

  function getImageUrl(path: string) {
    return imageUrls[path] ?? "";
  }

  async function verifyDeletePermission(
    authorId: string | null
  ) {
    if (!supabase) return false;

    const { data, error } =
      await supabase.auth.getUser();

    return (
      !error &&
      !!data.user &&
      (
        data.user.id === ADMIN_UID ||
        data.user.id === authorId
      )
    );
  }

  async function toggleLike() {
    if (!supabase || !post || liking || saving) {
      return;
    }

    setActionError("");
    setLiking(true);

    try {
      const {
        data: authData,
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !authData.user) {
        setActionError(
          "좋아요를 누르려면 로그인해 주세요."
        );

        return;
      }

      const userId = authData.user.id;

      const result = isLiked
        ? await supabase
            .from("tortoise_post_likes")
            .delete()
            .eq("post_id", post.id)
            .eq("user_id", userId)

        : await supabase
            .from("tortoise_post_likes")
            .insert({
              post_id: post.id,
              user_id: userId,
            });

      if (result.error) {
        setActionError(
          "좋아요 처리에 실패했습니다. 다시 시도해 주세요."
        );

        console.error(result.error.message);
      }

      const [countResult, ownResult] =
        await Promise.all([
          supabase
            .from("tortoise_post_likes")
            .select("post_id", {
              count: "exact",
              head: true,
            })
            .eq("post_id", post.id),

          supabase
            .from("tortoise_post_likes")
            .select("post_id")
            .eq("post_id", post.id)
            .eq("user_id", userId)
            .maybeSingle(),
        ]);

      if (!countResult.error) {
        setLikeCount(countResult.count ?? 0);
      }

      if (!ownResult.error) {
        setIsLiked(!!ownResult.data);
      }
    } catch {
      setActionError(
        "좋아요 처리 중 오류가 발생했습니다."
      );
    } finally {
      setLiking(false);
    }
  }

  function clearNewImages() {
    setNewImages((previous) => {
      previous.forEach((item) => {
        URL.revokeObjectURL(item.preview);
      });

      return [];
    });
  }

  function startPostEdit() {
    if (
      !post ||
      !user ||
      post.author_id !== user.id
    ) {
      return;
    }

    setPostCategory(post.category);
    setPostTitle(post.title);
    setPostContent(post.content);
    setKeptImages([...post.image_paths]);

    clearNewImages();
    setActionError("");
    setEditingPost(true);
  }

  function cancelPostEdit() {
    if (saving) return;

    clearNewImages();
    setEditingPost(false);
    setActionError("");
    setStatus("");
  }

  function handleImageSelect(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const files = Array.from(
      event.target.files ?? []
    );

    event.target.value = "";

    if (!files.length) return;

    setActionError("");

    if (
      keptImages.length +
        newImages.length +
        files.length >
      MAX_IMAGES
    ) {
      setActionError(
        `사진은 최대 ${MAX_IMAGES}장까지 첨부할 수 있습니다.`
      );

      return;
    }

    for (const file of files) {
      if (
        !Object.prototype.hasOwnProperty.call(
          EXTENSIONS,
          file.type
        )
      ) {
        setActionError(
          "JPG, PNG, WEBP 사진만 첨부할 수 있습니다."
        );

        return;
      }

      if (
        file.size === 0 ||
        file.size > MAX_SIZE
      ) {
        setActionError(
          "사진 1장의 크기는 5MB 이하여야 합니다."
        );

        return;
      }
    }

    const selected: NewImage[] = files.map(
      (file) => ({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
      })
    );

    setNewImages((previous) => [
      ...previous,
      ...selected,
    ]);
  }

  function removeNewImage(id: string) {
    setNewImages((previous) => {
      const item = previous.find(
        (image) => image.id === id
      );

      if (item) {
        URL.revokeObjectURL(item.preview);
      }

      return previous.filter(
        (image) => image.id !== id
      );
    });
  }

  async function savePostEdit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!supabase || !post || saving) return;

    const title = postTitle.trim();
    const content = postContent.trim();

    if (
      title.length < 2 ||
      title.length > 100
    ) {
      setActionError(
        "제목은 2~100자로 입력해 주세요."
      );

      return;
    }

    if (!content || content.length > 20000) {
      setActionError(
        "본문은 1~20,000자로 입력해 주세요."
      );

      return;
    }

    if (
      keptImages.length +
        newImages.length >
      MAX_IMAGES
    ) {
      setActionError(
        "사진은 최대 5장까지 첨부할 수 있습니다."
      );

      return;
    }

    setSaving(true);
    setActionError("");
    setStatus("");

    const uploadedPaths: string[] = [];
    let databaseSaved = false;

    try {
      const {
        data: authData,
        error: authError,
      } = await supabase.auth.getUser();

      if (
        authError ||
        !authData.user ||
        authData.user.id !== post.author_id
      ) {
        throw new Error(
          "게시글 수정 권한이 없습니다."
        );
      }

      const currentUser = authData.user;

      for (
        let index = 0;
        index < newImages.length;
        index++
      ) {
        const item = newImages[index];

        const extension =
          EXTENSIONS[item.file.type];

        const path =
          `${currentUser.id}/${crypto.randomUUID()}.${extension}`;

        setStatus(
          `사진 업로드 중... (${index + 1}/${newImages.length})`
        );

        const {
          error: uploadError,
        } = await supabase.storage
          .from(BUCKET)
          .upload(path, item.file, {
            contentType: item.file.type,
            cacheControl: "60",
            upsert: false,
          });

        if (uploadError) {
          throw new Error(
            `사진 업로드 실패: ${uploadError.message}`
          );
        }

        uploadedPaths.push(path);
      }

      setStatus(
        "게시글 수정 사항 저장 중..."
      );

      const finalPaths = [
        ...keptImages,
        ...uploadedPaths,
      ];

      const {
        data,
        error: updateError,
      } = await supabase
        .from("tortoise_posts")
        .update({
          category: postCategory,
          title,
          content,
          image_paths: finalPaths,
          updated_at:
            new Date().toISOString(),
        })
        .eq("id", post.id)
        .eq("author_id", currentUser.id)
        .select(postFields)
        .single();

      if (updateError || !data) {
        throw new Error(
          updateError?.message ??
            "게시글 수정에 실패했습니다."
        );
      }

      databaseSaved = true;

      const oldPaths =
        post.image_paths.filter(
          (path) =>
            !keptImages.includes(path)
        );

      setPost({
        ...(data as Post),
        image_paths:
          data.image_paths ?? [],
      });

      setEditingPost(false);
      clearNewImages();
      setStatus("");

      // 기존 사진 중 다른 게시글에서
      // 참조하지 않는 사진만 삭제
      let cleanupWarning = false;

      const removable: string[] = [];

      for (
        const path of Array.from(
          new Set(oldPaths)
        )
      ) {
        if (
          !path.startsWith(
            `${currentUser.id}/`
          )
        ) {
          cleanupWarning = true;
          continue;
        }

        const {
          data: refs,
          error: refsError,
        } = await supabase
          .from("tortoise_posts")
          .select("id")
          .contains("image_paths", [path])
          .limit(1);

        if (refsError) {
          cleanupWarning = true;
          continue;
        }

        if (!refs?.length) {
          removable.push(path);
        }
      }

      if (removable.length > 0) {
        const {
          data: removed,
          error: removeError,
        } = await supabase.storage
          .from(BUCKET)
          .remove(removable);

        if (
          removeError ||
          (removed?.length ?? 0) !==
            removable.length
        ) {
          cleanupWarning = true;
        }
      }

      if (cleanupWarning) {
        setActionError(
          "게시글 수정은 완료됐지만 일부 사진 파일 정리에 실패했습니다."
        );
      }
    } catch (caught) {
      if (
        !databaseSaved &&
        uploadedPaths.length
      ) {
        const {
          error: cleanupError,
        } = await supabase.storage
          .from(BUCKET)
          .remove(uploadedPaths);

        if (cleanupError) {
          console.error(
            "새 사진 정리 실패:",
            cleanupError.message
          );
        }
      }

      setActionError(
        databaseSaved
          ? "게시글은 수정됐지만 일부 사진 정리에 실패했습니다."
          : caught instanceof Error
            ? caught.message
            : "게시글 수정 중 오류가 발생했습니다."
      );
    } finally {
      setSaving(false);
      setStatus("");
    }
  }

  // 작성자 및 관리자 게시글 삭제
  async function deletePost() {
    if (!supabase || !post || saving) return;

    if (
      !window.confirm(
        "게시글과 연결된 모든 댓글·답글·좋아요를 삭제하시겠습니까? 첨부 사진도 정리되며 복구할 수 없습니다."
      )
    ) {
      return;
    }

    setSaving(true);
    setActionError("");

    let deleted = false;

    try {
      if (
        !(await verifyDeletePermission(
          post.author_id
        ))
      ) {
        setActionError(
          "게시글 삭제 권한이 없습니다."
        );

        return;
      }

      const deletion = supabase.from("tortoise_posts").delete().eq("id", post.id);
      const scopedDeletion = post.author_id === null
        ? deletion.is("author_id", null)
        : deletion.eq("author_id", post.author_id);
      const { data, error } = await scopedDeletion
        .select(
          "id, author_id, image_paths"
        )
        .single();

      if (error || !data) {
        throw new Error(
          "게시글 삭제에 실패했습니다."
        );
      }

      deleted = true;

      const paths = Array.from(
        new Set<string>(
          data.image_paths ?? []
        )
      );

      let cleanupWarning = false;
      const removable: string[] = [];

      for (const path of paths) {
        if (
          !path.startsWith(
            `${data.author_id}/`
          )
        ) {
          cleanupWarning = true;
          continue;
        }

        const {
          data: refs,
          error: refsError,
        } = await supabase
          .from("tortoise_posts")
          .select("id")
          .contains("image_paths", [path])
          .limit(1);

        if (refsError) {
          cleanupWarning = true;
          continue;
        }

        if (!refs?.length) {
          removable.push(path);
        }
      }

      if (removable.length) {
        const {
          data: removed,
          error: storageError,
        } = await supabase.storage
          .from(BUCKET)
          .remove(removable);

        if (
          storageError ||
          (removed?.length ?? 0) !==
            removable.length
        ) {
          cleanupWarning = true;

          console.error(
            "사진 정리 결과:",
            storageError?.message,
            removable
          );
        }
      }

      if (cleanupWarning) {
        window.alert(
          "게시글은 삭제됐지만 일부 사진은 정리되지 않았습니다. Supabase Storage를 확인해 주세요."
        );
      }
    } catch (caught) {
      if (deleted) {
        window.alert(
          "게시글은 삭제됐지만 사진 정리 중 오류가 발생했습니다."
        );
      } else {
        setActionError(
          caught instanceof Error
            ? caught.message
            : "게시글 삭제 중 오류가 발생했습니다."
        );
      }
    } finally {
      setSaving(false);

      if (deleted) {
        router.push("/community");
        router.refresh();
      }
    }
  }

  if(post?.author_id && blocked.includes(post.author_id)) return <main className="container-site py-12">차단한 회원의 게시글입니다.</main>;
  const isAdmin = user?.id === ADMIN_UID;

  const isPostOwner =
    !!post &&
    !!user &&
    post.author_id === user.id;

  return (
    <main className="container-site min-h-screen min-w-0 pb-32 pt-5 text-[#405a46] sm:pt-9 md:pb-24">
      <Link
        href="/community"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#62866a]"
      >
        <ArrowLeft size={17} />
        커뮤니티로 돌아가기
      </Link>

      {loading ? (
        <div className="mt-5 rounded-3xl bg-white px-5 py-12 text-center sm:mt-8 sm:p-12">
          게시글을 불러오는 중입니다...
        </div>
      ) : error || !post ? (
        <section className="mt-5 rounded-3xl bg-white px-5 py-12 text-center sm:mt-8 sm:p-12">
          <Turtle
            size={42}
            className="mx-auto text-[#9db69d]"
          />

          <h1 className="font-hand mt-5 text-3xl">
            게시글을 찾을 수 없어요
          </h1>

          <p className="mt-4 text-sm text-[#819482]">
            {error}
          </p>
        </section>
      ) : (
        <>
          <article className="mt-5 min-w-0 overflow-hidden rounded-[20px] border border-[#e3e9df] bg-white shadow-sm sm:mt-8 sm:rounded-[24px]">
            <header className="border-b border-[#edf0e9] bg-[#f5f9f2] px-4 py-6 sm:px-6 sm:py-9 md:px-10">
              {editingPost && isPostOwner ? (
                <form
                  onSubmit={savePostEdit}
                  className="min-w-0 space-y-5"
                >
                  <h1 className="font-hand text-3xl">
                    게시글 수정
                  </h1>

                  <div>
                    <label
                      htmlFor="edit-category"
                      className="mb-2 block text-sm font-bold"
                    >
                      게시판
                    </label>

                    <select
                      id="edit-category"
                      value={postCategory}
                      disabled={saving}
                      onChange={(event) =>
                        setPostCategory(
                          event.target.value as Category
                        )
                      }
                      className="min-h-12 w-full min-w-0 rounded-xl border border-[#dce7d8] bg-white p-3 text-base outline-none focus:border-[#83a78a] sm:text-sm"
                    >
                      <option value="free">
                        자유게시판
                      </option>

                      <option value="tips">
                        정보 및 TIP 공유하기
                      </option>

                      <option value="question">
                        질문
                      </option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-title"
                      className="mb-2 block text-sm font-bold"
                    >
                      제목
                    </label>

                    <input
                      id="edit-title"
                      value={postTitle}
                      disabled={saving}
                      onChange={(event) =>
                        setPostTitle(
                          event.target.value
                        )
                      }
                      maxLength={100}
                      required
                      className="min-h-12 w-full min-w-0 rounded-xl border border-[#dce7d8] bg-white p-3 text-base outline-none focus:border-[#83a78a] sm:text-sm"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-content"
                      className="mb-2 block text-sm font-bold"
                    >
                      내용
                    </label>

                    <textarea
                      id="edit-content"
                      value={postContent}
                      disabled={saving}
                      onChange={(event) =>
                        setPostContent(
                          event.target.value
                        )
                      }
                      maxLength={20000}
                      rows={12}
                      required
                      className="w-full min-w-0 rounded-xl border border-[#dce7d8] bg-white p-4 text-base leading-7 outline-none focus:border-[#83a78a] sm:text-sm"
                    />
                  </div>

                  {/* 사진 수정 */}
                  <div className="border-t border-[#e3e9df] pt-6">
                    <div className="mb-4 flex items-center justify-between">
                      <h2 className="flex items-center gap-2 text-sm font-bold">
                        <ImageIcon size={18} />
                        사진 수정
                      </h2>

                      <span className="text-xs text-[#829482]">
                        {keptImages.length +
                          newImages.length}
                        {" / "}
                        {MAX_IMAGES}장
                      </span>
                    </div>

                    <p className="mb-4 text-xs leading-6 text-[#829482]">
                      기존 사진을 제외하거나
                      새 사진을 추가할 수 있습니다.
                      수정 완료를 누르면 저장됩니다.
                    </p>

                    {(keptImages.length > 0 ||
                      newImages.length > 0) && (
                      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                        {keptImages.map(
                          (path, index) => (
                            <div
                              key={`${path}-${index}`}
                              className="relative aspect-square overflow-hidden rounded-2xl bg-[#eef3ea]"
                            >
                              {getImageUrl(path) && (
                                <Image
                                  src={getImageUrl(path)}
                                  alt={`기존 사진 ${index + 1}`}
                                  fill
                                  unoptimized
                                  className="object-cover"
                                />
                              )}

                              <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  setKeptImages(
                                    (previous) =>
                                      previous.filter(
                                        (item) =>
                                          item !== path
                                      )
                                  )
                                }
                                aria-label="기존 사진 제외"
                                className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-red-500 shadow-sm disabled:opacity-50"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          )
                        )}

                        {newImages.map((item) => (
                          <div
                            key={item.id}
                            className="relative aspect-square overflow-hidden rounded-2xl bg-[#eef3ea]"
                          >
                            <Image
                              src={item.preview}
                              alt={item.file.name}
                              fill
                              unoptimized
                              className="object-cover"
                            />

                            <span className="absolute bottom-2 left-2 rounded-full bg-[#668b6c] px-2 py-1 text-[10px] font-bold text-white">
                              새 사진
                            </span>

                            <button
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                removeNewImage(item.id)
                              }
                              aria-label="새 사진 제외"
                              className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-red-500 shadow-sm disabled:opacity-50"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={saving}
                      onChange={handleImageSelect}
                      className="hidden"
                      aria-label="추가할 사진 선택"
                    />

                    <button
                      type="button"
                      disabled={
                        saving ||
                        keptImages.length +
                          newImages.length >=
                          MAX_IMAGES
                      }
                      onClick={() =>
                        fileInputRef.current?.click()
                      }
                      className="flex min-h-32 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#cddfca] bg-white px-4 py-6 text-[#719273] hover:bg-[#f0f7ed] disabled:opacity-50 sm:px-5 sm:py-8"
                    >
                      <ImagePlus size={28} />

                      <span className="mt-3 text-sm font-bold">
                        사진 추가하기
                      </span>

                      <span className="mt-2 text-xs">
                        JPG, PNG, WEBP ·
                        1장당 최대 5MB
                      </span>
                    </button>
                  </div>

                  {actionError && (
                    <p
                      role="alert"
                      className="rounded-xl bg-red-50 p-4 text-sm text-red-600"
                    >
                      {actionError}
                    </p>
                  )}

                  {status && (
                    <p
                      role="status"
                      className="rounded-xl bg-[#edf4e9] p-4 text-sm text-[#62866a]"
                    >
                      {status}
                    </p>
                  )}

                  <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={cancelPostEdit}
                      className="min-h-12 w-full rounded-full border border-[#dce7d8] bg-white px-6 py-3 text-sm disabled:opacity-50 sm:w-auto"
                    >
                      취소
                    </button>

                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-12 w-full rounded-full bg-[#668b6c] px-6 py-3 text-sm font-bold text-white disabled:opacity-50 sm:w-auto"
                    >
                      {saving
                        ? "저장 중..."
                        : "수정 완료"}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <span className="inline-flex rounded-full bg-[#e4efdf] px-4 py-2 text-xs font-bold text-[#62866a]">
                    {categoryNames[post.category]}
                  </span>

                  <h1 className="font-hand mt-4 break-words text-[27px] leading-snug sm:mt-6 sm:text-3xl md:text-4xl">
                    {post.title}
                  </h1>

                  {/* 작성자 닉네임 */}
                  <div className="mt-4">
                    <PostAuthor
                      postId={post.id}
                      authorId={post.author_id}
                    />
                  </div>

                  <SafetyActions kind="post" id={post.id} author={post.author_id}/>
                  {/* 공지글 관리 */}
                  <PostNoticeControl
                    key={post.id}
                    postId={post.id}
                    isAdmin={isAdmin}
                    disabled={saving}
                  />

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 sm:mt-5 sm:gap-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-[#829482] sm:text-xs">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays size={15} />

                        {formatDate(post.created_at)}
                      </span>

                      <span className="inline-flex items-center gap-1">
                        <Eye size={15} />

                        조회{" "}

                        {post.view_count.toLocaleString(
                          "ko-KR"
                        )}
                      </span>
                    </div>

                    {(isPostOwner || isAdmin) && (
                      <div className="flex items-center gap-2 sm:gap-3">
                        {isPostOwner && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={startPostEdit}
                            className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#668b6c]"
                          >
                            <Pencil size={15} />
                            수정
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={saving}
                          onClick={deletePost}
                          className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-bold text-red-500"
                        >
                          <Trash2 size={15} />

                          {isPostOwner
                            ? "삭제"
                            : "관리자 삭제"}
                        </button>
                      </div>
                    )}
                  </div>

                  {actionError && (
                    <p
                      role="alert"
                      className="mt-4 text-sm text-red-600"
                    >
                      {actionError}
                    </p>
                  )}
                </>
              )}
            </header>

            {!(editingPost && isPostOwner) && (
              <div className="min-w-0 px-4 py-7 sm:px-6 sm:py-10 md:px-10">
                <div className="min-h-[100px] whitespace-pre-wrap break-words text-[15px] leading-7 sm:min-h-[120px] sm:text-sm sm:leading-8 md:text-base">
                  {post.content}
                </div>

                {/* 첨부 사진 */}
                {post.image_paths.length > 0 && (
                  <section className="mt-7 border-t border-[#edf0e9] pt-6 sm:mt-9 sm:pt-8">
                    <div className="mb-5 flex items-center gap-2 text-[#668b6c]">
                      <ImageIcon size={20} />

                      <h2 className="text-sm font-bold">
                        첨부 사진{" "}
                        {post.image_paths.length}장
                      </h2>
                    </div>

                    <div className="grid min-w-0 gap-3 sm:grid-cols-2 sm:gap-4">
                      {post.image_paths.map(
                        (path, index) => (
                          getImageUrl(path) ? <a
                            key={`${path}-${index}`}
                            href={getImageUrl(path)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block overflow-hidden rounded-2xl border border-[#e3e9df] bg-[#f4f7f1]"
                            aria-label={`첨부 사진 ${index + 1} 크게 보기`}
                          >
                            <div className="relative aspect-[4/3] w-full">
                              <Image
                                src={getImageUrl(path)}
                                alt={`게시글 첨부 사진 ${index + 1}`}
                                fill
                                unoptimized
                                sizes="(max-width: 640px) 100vw, 50vw"
                                className="object-contain"
                              />
                            </div>
                          </a> : null
                        )
                      )}
                    </div>
                  </section>
                )}

                {/* 좋아요 */}
                <div className="mt-8 flex flex-col items-center border-t border-[#edf0e9] pt-7 sm:mt-10 sm:pt-8">
                  <button
                    type="button"
                    disabled={liking || saving}
                    onClick={toggleLike}
                    aria-pressed={isLiked}
                    className={`inline-flex min-h-12 items-center justify-center gap-3 rounded-full border px-7 py-3 text-sm font-bold transition disabled:opacity-50 ${
                      isLiked
                        ? "border-[#efc5c8] bg-[#fff0f1] text-[#de7481]"
                        : "border-[#dce7d8] bg-white text-[#718573] hover:bg-[#f5f9f2]"
                    }`}
                  >
                    <Heart
                      size={20}
                      fill={
                        isLiked
                          ? "currentColor"
                          : "none"
                      }
                    />

                    {isLiked
                      ? "좋아요 취소"
                      : "좋아요"}

                    <span>
                      {likeCount.toLocaleString(
                        "ko-KR"
                      )}
                    </span>
                  </button>

                  {!user && (
                    <p className="mt-3 text-xs text-[#9baa99]">
                      좋아요는 로그인 후
                      누를 수 있습니다.
                    </p>
                  )}
                </div>
              </div>
            )}
          </article>

          {/* 댓글 및 대댓글 */}
          <CommunityComments
            key={post.id}
            postId={post.id}
            user={user}
          />

          <div className="mt-7 flex justify-center sm:mt-8">
            <Link
              href="/community"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#668b6c] px-7 py-3 text-sm font-bold text-white"
            >
              <ArrowLeft size={17} />
              게시글 목록
            </Link>
          </div>
        </>
      )}
    </main>
  );
}
