import { NextRequest, NextResponse } from "next/server";
import { AccountService } from "@/lib/services/account";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const updated = AccountService.disconnectAccount(id);
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, account: updated });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to disconnect account." },
      { status: 500 }
    );
  }
}
