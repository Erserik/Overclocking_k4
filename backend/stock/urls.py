from django.urls import path

from . import auth, views

urlpatterns = [
    path('auth/me/', auth.MeView.as_view()),
    path('auth/login/', auth.LoginView.as_view()),
    path('auth/logout/', auth.LogoutView.as_view()),
    path('products/', views.products),
    path('reset/', views.reset),
    path('seed/', views.seed),
    path('check/', views.check),
    path('orders/', views.orders),
    path('orders/<int:pk>/', views.order_detail),
    path('orders/<int:pk>/cancel/', views.order_cancel),
    path('orders/<int:pk>/issue/', views.order_issue),
    path('journal/', views.journal),
    path('arena/race/', views.arena_race),
    path('arena/replay/', views.arena_replay),
    path('experiment/', views.experiment),
]
