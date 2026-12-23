/** /register: accounts come from signing in with Google, so this opens /login (keeping ?next=). */
import { RegisterRedirect } from "../login/auth";

export default function RegisterScreen() {
  return <RegisterRedirect />;
}
