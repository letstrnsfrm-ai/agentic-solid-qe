import type { Page } from '@playwright/test';
import { LoginFormComponent } from '@components/login-form.component';
import { RegisterFormComponent } from '@components/register-form.component';
import { HeaderBarComponent } from '@components/header-bar.component';

export class AuthPage {
  readonly loginForm: LoginFormComponent;
  readonly registerForm: RegisterFormComponent;
  readonly headerBar: HeaderBarComponent;

  constructor(private readonly page: Page) {
    this.loginForm = new LoginFormComponent(page);
    this.registerForm = new RegisterFormComponent(page);
    this.headerBar = new HeaderBarComponent(page);
  }

  async openLogin(): Promise<void> {
    await this.page.goto('/login');
  }

  async openRegister(): Promise<void> {
    await this.page.goto('/register');
  }

  async openProtectedRoute(routePath: string): Promise<void> {
    await this.page.goto(routePath);
  }
}
