import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { PostService } from "@/lib/services/post";
import { POST as approvalRoute, GET as approvalHistoryRoute } from "@/app/api/posts/[id]/approval/route";
import { POST as duplicateRoute } from "@/app/api/posts/[id]/duplicate/route";
import { NextRequest } from "next/server";

describe("Approval & Post Lifecycle REST APIs", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("handles submit, reject, resubmit, and approve via POST /api/posts/[id]/approval", async () => {
    const post = PostService.createPost({
      title: "API Lifecycle Post",
      masterContent: "Draft content",
      platforms: ["x"],
    });

    // 1. Submit for approval
    const submitReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit", actor: "Alice Author" }),
    });
    const submitRes = await approvalRoute(submitReq, { params: Promise.resolve({ id: post.id }) });
    expect(submitRes.status).toBe(200);
    const submitData = await submitRes.json();
    expect(submitData.post.status).toBe("PENDING_APPROVAL");

    // 2. Reject without reason must return 400
    const rejectNoReasonReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reject", reason: "" }),
    });
    const rejectNoReasonRes = await approvalRoute(rejectNoReasonReq, { params: Promise.resolve({ id: post.id }) });
    expect(rejectNoReasonRes.status).toBe(400);

    // 3. Reject with reason
    const rejectReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reject", reason: "Please revise tone", actor: "Bob Reviewer" }),
    });
    const rejectRes = await approvalRoute(rejectReq, { params: Promise.resolve({ id: post.id }) });
    expect(rejectRes.status).toBe(200);
    const rejectData = await rejectRes.json();
    expect(rejectData.post.status).toBe("REJECTED");
    expect(rejectData.post.rejection_reason).toBe("Please revise tone");

    // 4. Resubmit
    const resubmitReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "resubmit", actor: "Alice Author" }),
    });
    const resubmitRes = await approvalRoute(resubmitReq, { params: Promise.resolve({ id: post.id }) });
    expect(resubmitRes.status).toBe(200);
    const resubmitData = await resubmitRes.json();
    expect(resubmitData.post.status).toBe("PENDING_APPROVAL");

    // 5. Approve
    const approveReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve", actor: "Carol Admin" }),
    });
    const approveRes = await approvalRoute(approveReq, { params: Promise.resolve({ id: post.id }) });
    expect(approveRes.status).toBe(200);
    const approveData = await approveRes.json();
    expect(approveData.post.status).toBe("APPROVED");

    // 6. Check history via GET /api/posts/[id]/approval
    const historyReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/approval`);
    const historyRes = await approvalHistoryRoute(historyReq, { params: Promise.resolve({ id: post.id }) });
    expect(historyRes.status).toBe(200);
    const historyData = await historyRes.json();
    expect(historyData.history).toHaveLength(4);

    // 7. Duplicate post via POST /api/posts/[id]/duplicate
    const dupReq = new NextRequest(`http://localhost:3000/api/posts/${post.id}/duplicate`, { method: "POST" });
    const dupRes = await duplicateRoute(dupReq, { params: Promise.resolve({ id: post.id }) });
    expect(dupRes.status).toBe(201);
    const dupData = await dupRes.json();
    expect(dupData.post.title).toContain("(Copy)");
    expect(dupData.post.status).toBe("DRAFT");
  });
});
