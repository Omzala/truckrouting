from django.urls import path

from planner.api import views

urlpatterns = [
    path("health/", views.HealthView.as_view()),
    path("places/", views.PlaceSearchView.as_view()),
    path("places/nearby/", views.NearbyPlaceView.as_view()),
    path("risk-rules/", views.RiskRulesView.as_view()),
    path("routes/", views.RoutesView.as_view()),
    path("trips/", views.TripView.as_view()),
    path("corridor/", views.CorridorView.as_view()),
    path("freight/", views.FreightView.as_view()),
    path("warnings/", views.WarningsView.as_view()),
]
