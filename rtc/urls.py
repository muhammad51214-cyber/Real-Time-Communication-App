from django.urls import path
from . import views

app_name = "rtc"

urlpatterns = [
    path("", views.home, name="home"),
    path("start/", views.start, name="start"),
    path("room/<slug:room>/", views.room, name="room"),
]