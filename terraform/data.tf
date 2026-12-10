data "cloudstack_zone" "target" {
  filter {
    name  = "name"
    value = var.zone_name
  }
}

data "cloudstack_template" "ubuntu" {
  template_filter = "featured"

  filter {
    name  = "name"
    value = var.template_name
  }
}

data "cloudstack_service_offering" "small" {
  filter {
    name  = "name"
    value = "^${var.small_offering_name}$"
  }
}

data "cloudstack_service_offering" "medium" {
  filter {
    name  = "name"
    value = "^${var.medium_offering_name}$"
  }
}

