from django.contrib.auth.decorators import login_required
from django.shortcuts import redirect, render
from django.views.decorators.http import require_http_methods
from .forms import RegisterForm
from django.utils.crypto import get_random_string
from urllib.parse import urlparse

def home(request):
    if request.method == "POST":
        # New join flow: accept either a full URL or a plain room slug
        join_url = request.POST.get("join_url", "").strip()
        room = request.POST.get("room", "").strip()  # legacy support
        target = join_url or room
        if target:
            # If full URL, try to extract the slug from /room/<slug>/
            if target.startswith("http://") or target.startswith("https://"):
                try:
                    path = urlparse(target).path
                    # Expect /room/<slug>/ maybe with trailing slash
                    parts = [p for p in path.split("/") if p]
                    if len(parts) >= 2 and parts[0] == "room":
                        slug = parts[1]
                        return redirect("rtc:room", room=slug)
                    # If it doesn't match, just go to it directly
                    return redirect(target)
                except Exception:
                    pass
            # Otherwise treat as slug
            return redirect("rtc:room", room=target)
    return render(request, "rtc/home.html")

@login_required
def room(request, room):
    return render(request, "rtc/room.html", {"room": room, "username": request.user.username})

@require_http_methods(["GET", "POST"])
def register(request):
    if request.user.is_authenticated:
        return redirect("rtc:home")

    if request.method == "POST":
        form = RegisterForm(request.POST)
        if form.is_valid():
            form.save()
            return redirect("/accounts/login/")
    else:
        form = RegisterForm()
    return render(request, "registration/register.html", {"form": form})


@login_required
def start(request):
    """Create a new room slug and redirect to it for an immediate call start."""
    # 8-char slug with lowercase letters and digits
    slug = get_random_string(8).lower()
    return redirect("rtc:room", room=slug)