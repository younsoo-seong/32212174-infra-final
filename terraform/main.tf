locals {
  common_tags = {
    Project     = var.project_tag
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

module "network" {
  source = "./modules/network"

  shared_network_id = var.shared_network_id
  network_cidr      = var.network_cidr
  admin_cidr        = var.admin_cidr
}

module "compute" {
  source = "./modules/compute"

  project_tag          = var.project_tag
  environment          = var.environment
  zone_id              = data.cloudstack_zone.target.id
  template_id          = data.cloudstack_template.ubuntu.id
  network_id           = module.network.network_id
  network_cidr         = module.network.network_cidr
  admin_cidr           = var.admin_cidr
  ssh_public_key       = var.ssh_public_key
  small_offering_name  = data.cloudstack_service_offering.small.name
  medium_offering_name = data.cloudstack_service_offering.medium.name
  common_tags          = local.common_tags
}
