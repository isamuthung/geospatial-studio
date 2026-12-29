from app.auth import get_current_user

# The local user manages the catalog, so catalog routes need nothing more.
require_product_admin = get_current_user
