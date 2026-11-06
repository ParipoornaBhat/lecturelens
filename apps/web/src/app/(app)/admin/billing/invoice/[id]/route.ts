import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { generateInvoicePdf, getInvoice } from "@lecturelens/core/services/billing";
import { requireApiUser } from "@/server/authz";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiUser();
    const { id } = await params;

    const invoice = await getInvoice(id);
    if (!invoice || invoice.institutionId !== user.institutionId) {
      notFound();
    }

    const pdfBuffer = await generateInvoicePdf(id);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="invoice-${id.slice(0, 8)}.pdf"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "UNAUTHENTICATED") {
      return new NextResponse("Unauthorized", { status: 401 });
    }
    return new NextResponse("Error generating invoice PDF", { status: 500 });
  }
}
