import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(process.env.API_URL));
const { chromium } = createRequire(import.meta.url)(process.env.LT_BROWSER_MODULES + "/playwright-core");
const browser = await chromium.launch({channel:"chrome",headless:true});
const base="http://127.0.0.1:3218";
const email="browser-"+randomUUID()+"@example.test";
const password=randomUUID()+"Aa!";
const admin=createClient(process.env.API_URL,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const mobile=await browser.newPage({viewport:{width:390,height:844}});
const desktop=await browser.newPage({viewport:{width:1366,height:850}});
try {
  // The isolated browser suite exercises the real local Auth admission trigger.
  // Keep the already-validated Edge Function as a separately tested service
  // boundary rather than starting another runtime in this browser harness.
  await mobile.route("**/functions/v1/signup-admission*",async route=>{
    const request=route.request();
    const origin=request.headers().origin??"";
    if(origin!==base) {
      console.error("Unexpected isolated signup origin",origin);
      return route.fulfill({status:403});
    }
    if(request.method()==="OPTIONS") return route.fulfill({
      status:204,
      headers:{
        "access-control-allow-origin":origin,
        "access-control-allow-methods":"POST, OPTIONS",
        "access-control-allow-headers":request.headers()["access-control-request-headers"]??"apikey,authorization,content-type,x-client-info",
        "access-control-max-age":"600",
      },
    });
    const body=request.postDataJSON();
    console.log("Intercepted isolated signup admission",request.method(),request.url(),body?.kind);
    if(body?.kind!=="email"||body.ageConfirmed!==true||body.termsAgreed!==true||body.privacyRead!==true) {
      return route.fulfill({status:400,headers:{"access-control-allow-origin":origin},json:{status:"invalid"}});
    }
    const issued=await admin.rpc("lt_issue_adult_signup",{email_address:String(body.email??"").trim().toLowerCase()});
    if(issued.error) console.error("Isolated signup admission RPC failed",issued.error.code,issued.error.message);
    return route.fulfill({
      status:issued.error?503:200,
      headers:{"access-control-allow-origin":origin,"cache-control":"no-store"},
      json:issued.error?{status:"unavailable"}:{admission:issued.data},
    });
  });
  await mobile.goto(base+"/login");
  await mobile.getByRole("button",{name:"회원가입하기"}).click();
  const ageLabel=mobile.locator("label").filter({hasText:"만 14세 이상입니다."});
  const ageCheck=ageLabel.locator('input[type="checkbox"]');
  assert.equal(await ageCheck.evaluate(element=>element.required),true);
  await ageCheck.check();
  await mobile.getByPlaceholder("2~20자 닉네임").fill("가입검증");
  await mobile.locator('input[type=email]').fill(email);
  await mobile.locator('input[type=password]').fill(password);
  await mobile.getByText("전체 확인 및 동의").click();
  await mobile.locator('button[type=submit]').click();
  const immediateSession=await mobile.waitForURL(base+"/my",{timeout:10000}).then(()=>true).catch(()=>false);
  if(!immediateSession) {
    const otpPrompt=mobile.getByText("인증 메일을 보냈습니다.");
    if(!await otpPrompt.isVisible().catch(()=>false)) {
      throw new Error(`isolated signup did not reach the OTP confirmation state: ${await mobile.locator("body").innerText()}`);
    }
    const listed=await admin.auth.admin.listUsers({page:1,perPage:1000});
    if(listed.error)throw listed.error;
    const created=listed.data.users.find(user=>user.email===email);
    assert.ok(created,"the admitted signup must create its Auth account before OTP delivery");
    const confirmed=await admin.auth.admin.updateUserById(created.id,{email_confirm:true});
    if(confirmed.error)throw confirmed.error;
    await mobile.goto(base+"/login");
    await mobile.locator('input[type=email]').fill(email);
    await mobile.locator('input[type=password]').fill(password);
    await mobile.locator('button[type=submit]').click();
    await mobile.waitForURL(base+"/my");
  }
  await mobile.locator("input[autocomplete=nickname]").fill("변경검증");
  await mobile.getByRole("button",{name:"프로필 저장"}).click();
  await mobile.getByText("닉네임이 변경되었습니다.").waitFor();
  await mobile.reload();
  await mobile.getByRole("heading",{name:"변경검증",exact:true}).waitFor();
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  await mobile.goto(base+"/community");
  await mobile.getByRole("heading",{name:"우리들의 이야기"}).waitFor();
  await mobile.getByLabel("게시글 정렬").selectOption("oldest");
  await mobile.getByLabel("게시글 검색").fill("B original");
  await mobile.getByText("검색 결과 1개").waitFor();
  await mobile.getByRole("link",{name:/B original/}).first().click();
  await mobile.getByRole("heading",{name:"B original",exact:true}).waitFor();
  const likeButton=mobile.getByRole("button",{name:/^좋아요 [0-9,]+$/});
  await likeButton.click();
  await mobile.getByRole("button",{name:/^좋아요 취소/}).waitFor();
  await mobile.getByRole("button",{name:/^좋아요 취소/}).click();
  await mobile.getByPlaceholder("따뜻한 댓글을 남겨주세요.").fill("모바일 댓글 회귀 검증");
  await mobile.getByRole("button",{name:"댓글 등록"}).click();
  await mobile.getByText("모바일 댓글 회귀 검증",{exact:true}).waitFor();
  await mobile.getByRole("button",{name:"답글 달기"}).click();
  await mobile.getByPlaceholder("따뜻한 답글을 남겨주세요.").fill("모바일 답글 회귀 검증");
  await mobile.getByRole("button",{name:"답글 등록"}).click();
  await mobile.getByText("모바일 답글 회귀 검증",{exact:true}).waitFor();
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  await mobile.goto(base+"/community/write");
  await mobile.getByPlaceholder("제목을 입력해 주세요").fill("모바일 게시글 회귀 검증");
  await mobile.getByPlaceholder("거북이와 함께한 이야기를 작성해 주세요.").fill("게시글 작성, 사진 업로드, 수정, 삭제를 확인합니다.");
  await mobile.getByLabel("게시글 사진 선택").setInputFiles({
    name:"regression.png",mimeType:"image/png",
    buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=","base64")
  });
  await mobile.getByRole("button",{name:"게시글 등록"}).click();
  await mobile.getByRole("heading",{name:"모바일 게시글 회귀 검증",exact:true}).waitFor();
  await mobile.getByRole("button",{name:"수정",exact:true}).click();
  await mobile.locator("#edit-title").fill("모바일 게시글 수정 회귀");
  await mobile.locator("#edit-content").fill("수정된 본문을 확인합니다.");
  await mobile.getByRole("button",{name:"수정 완료"}).click();
  await mobile.getByRole("heading",{name:"모바일 게시글 수정 회귀",exact:true}).waitFor();
  mobile.once("dialog",dialog=>dialog.accept());
  await mobile.getByRole("button",{name:"삭제",exact:true}).click();
  await mobile.waitForURL(base+"/community");
  await mobile.getByLabel("게시글 검색").fill("모바일 게시글 수정 회귀");
  await mobile.getByText("검색 결과 0개").waitFor();
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  await mobile.goto(base+"/growth");
  await mobile.getByRole("heading",{name:"우리 거북이 성장일기"}).waitFor();
  await mobile.getByRole("button",{name:"거북이 등록"}).click();
  await mobile.getByPlaceholder("예: 꼬북이").fill("모바일 검증 거북이");
  await mobile.getByPlaceholder("예: 헤르만 육지거북").fill("테스트 종");
  await mobile.getByRole("button",{name:"거북이 정보 저장"}).click();
  await mobile.getByRole("heading",{name:"모바일 검증 거북이"}).waitFor();
  await mobile.getByRole("button",{name:"기록 추가"}).click();
  await mobile.locator('input[type="date"]').fill("2026-11-27");
  await mobile.getByPlaceholder("예: 250").fill("250");
  await mobile.getByPlaceholder("예: 10.5").fill("10.5");
  await mobile.getByPlaceholder("오늘의 식사, 활동, 특이사항").fill("모바일 성장 기록 검증");
  await mobile.getByRole("button",{name:"기록 저장"}).click();
  await mobile.getByText("모바일 성장 기록 검증",{exact:true}).waitFor();
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));


  for (const route of ["/guide","/species"]) {
    await mobile.goto(base+route);
    await mobile.locator("h1").first().waitFor();
    assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }

  await mobile.goto(base+"/my");
  const withdrawalLink=mobile.getByRole("link",{name:"회원 탈퇴 신청 이메일 작성"});
  const withdrawalHref=await withdrawalLink.getAttribute("href");
  assert.ok(withdrawalHref?.startsWith("mailto:3254lee@naver.com?"));
  assert.match(decodeURIComponent(withdrawalHref??""),/LIKE TURTLE 회원 탈퇴 문의/);
  assert.match(decodeURIComponent(withdrawalHref??""),/비밀번호는 입력하지 마세요/);

  await mobile.goto(base+"/admin");
  await mobile.getByText("접근 권한이 없습니다").waitFor();
  const dashboardAdminId=process.env.TEST_ADMIN_ID;
  assert.match(dashboardAdminId??"",/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
    "test admin UUID must be generated by the isolated harness");
  const dashboardAdminEmail="dashboard-"+randomUUID()+"@example.test";
  const dashboardAdminPassword=randomUUID()+"Aa!";
  const adminMapping=await admin.from("lt_test_admins").insert({user_id:dashboardAdminId});
  if(adminMapping.error)throw adminMapping.error;
  const createdDashboardAdmin=await admin.auth.admin.createUser({
    id:dashboardAdminId,email:dashboardAdminEmail,password:dashboardAdminPassword,email_confirm:true
  });
  if(createdDashboardAdmin.error)throw createdDashboardAdmin.error;
  const adminPage=await browser.newPage({viewport:{width:390,height:844}});
  await adminPage.goto(base+"/login");
  await adminPage.locator("input[type=email]").fill(dashboardAdminEmail);
  await adminPage.locator("input[type=password]").fill(dashboardAdminPassword);
  await adminPage.locator('button[type=submit]').click();
  await adminPage.waitForURL(base+"/my");
  await adminPage.goto(base+"/admin");
  await adminPage.getByRole("heading",{name:"관리자 대시보드"}).waitFor();
  await adminPage.getByText("신고 관리",{exact:true}).waitFor();
  await adminPage.getByText("최근 7일 활동 현황",{exact:true}).waitFor();
  for(const [tab,heading] of [
    ["회원","최근 가입 회원"],
    ["게시글","최근 게시글"],
    ["댓글","최근 댓글 및 대댓글"],
    ["공지사항","현재 고정된 공지사항"],
  ]) {
    await adminPage.getByRole("button",{name:tab,exact:true}).click();
    await adminPage.getByRole("heading",{name:heading,exact:true}).waitFor();
  }
  assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await adminPage.close();
  const removedAdminMapping=await admin.from("lt_test_admins").delete().eq("user_id",dashboardAdminId);
  if(removedAdminMapping.error)throw removedAdminMapping.error;
  const recovery=await admin.auth.admin.generateLink({type:"recovery",email});
  if(recovery.error) throw recovery.error;
  // Use the locally generated recovery token; external email delivery is out of scope.
  await desktop.goto(base+"/reset-password?type=recovery&token_hash="+recovery.data.properties.hashed_token);
  const updated=randomUUID()+"Aa!";
  const inputs=desktop.locator("input[type=password]");
  await inputs.nth(0).fill(updated);
  await inputs.nth(1).fill(updated);
  await desktop.locator("button[type=submit]").click();
  await desktop.getByText("비밀번호가 변경되었습니다.",{exact:true}).waitFor();
  await desktop.goto(base+"/login");
  await desktop.locator("input[type=email]").fill(email);
  await desktop.locator("input[type=password]").fill(updated);
  await desktop.locator("button[type=submit]").click();
  await desktop.waitForURL(base+"/my");
  await desktop.getByRole("heading",{name:"변경검증",exact:true}).waitFor();
  assert.ok(await desktop.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  console.log("PASS: mobile signup and consent, profile edit and persistence, ordinary member admin denial, desktop password reset and login");
} finally {await browser.close();}

