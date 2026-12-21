from django.conf import settings
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from products.models import Product
from products.serializers import serialize_product


@api_view(["POST"])
def chat_view(request):
    message = str(request.data.get("message", "")).strip()
    if not message:
        return Response({"error": "Message cannot be empty."}, status=status.HTTP_400_BAD_REQUEST)
    if not settings.GEMINI_API_KEY:
        return Response({"error": "GEMINI_API_KEY is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    try:
        from google import genai
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        products = list(Product.objects.all()[:16])
        digest = "\n".join(
            f"- [{p.id}] {p.name} | Brand: {p.brand} | ₹{p.price} ({p.gender}, stock: {p.stock_count})"
            for p in products
        )
        history = request.data.get("history") or []
        convo = "\n".join(
            f"{'Shopper' if h.get('role') == 'user' else 'Stylist'}: {h.get('text', '')}"
            for h in history[-6:]
        )
        prompt = f"Catalog:\n{digest}\n\n{convo}\nShopper: {message}"
        resp = client.interactions.create(
            model="gemini-helium",
            input=prompt,
            system_instruction="You are SHINE's crisp fashion stylist. Keep answers to 2-4 short sentences and cite real catalog products and ₹ prices.",
            store=False,
        )
        reply = (resp.output_text or "").strip()
        suggested = [serialize_product(p) for p in products if p.name.lower() in reply.lower()][:3]
        return Response({"reply": reply, "suggestedProducts": suggested})
    except Exception as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
